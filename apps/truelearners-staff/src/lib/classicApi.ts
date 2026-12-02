import { createMiddleware } from '@tanstack/react-start';
import { isNotFound } from '@tanstack/react-router';
import { loginHref, SIGN_IN_REQUIRED } from 'zitejs/start';

// Classic answered every endpoint at /api/<id>, by POST, with Boom's payload on failure. src/routes/api/$endpoint.ts
// keeps those answers for callers outside the app.

type ServerFunction = (opts: { data: never }) => Promise<unknown>;

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    classicApi?: string[];
  }
}

// Any site may call, without cookies, as classic allowed.
const CORS = { 'access-control-allow-origin': '*' };

const STATUS_TEXT: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
};

const SIGN_IN_MESSAGE =
  'This endpoint requires authentication. Ensure the user is logged in with loginWithRedirect() before calling it.';

const failed = (
  statusCode: number,
  message: string,
  headers: Record<string, string> = {},
) =>
  Response.json(
    { statusCode, error: STATUS_TEXT[statusCode] ?? 'Error', message },
    { status: statusCode, headers: { ...CORS, ...headers } },
  );

const withCors = (response: Response) => {
  const headers = new Headers(response.headers);
  headers.set('access-control-allow-origin', '*');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

const pathOf = (href: string) => new URL(href, 'http://app').pathname;

// A signed-in function called signed out sends the caller to sign in, as it would a page.
const isSignIn = (response: Response) =>
  response.status >= 300 &&
  response.status < 400 &&
  pathOf(response.headers.get('location') ?? '') === pathOf(loginHref());

/**
 * Goes before the route's access middleware, which answers a failure with its status and the message the app's users
 * may read: this puts that answer in classic's shape. Anything else that fails reads as a bare 500.
 */
export const classicAnswers = createMiddleware().server(async ({ next }) => {
  let response: Response | undefined;
  try {
    response = (await next()).response;
  } catch (error) {
    return isNotFound(error)
      ? failed(404, 'Not Found')
      : failed(500, 'Internal Server Error');
  }
  if (!response) return failed(500, 'Internal Server Error');
  if (isSignIn(response)) return failed(401, SIGN_IN_MESSAGE);
  if (
    response.status < 400 ||
    response.headers.get('content-type')?.includes('json')
  )
    return withCors(response);
  const message = await response.text();
  return message === SIGN_IN_REQUIRED
    ? failed(401, SIGN_IN_MESSAGE)
    : failed(response.status, message);
});

const isStream = (value: unknown): value is AsyncIterable<unknown> =>
  typeof value === 'object' && value !== null && Symbol.asyncIterator in value;

// A function that streams answers as classic's did a call that didn't stream: with what it returned, or else its chunks.
const settled = async (result: unknown): Promise<unknown> => {
  if (!isStream(result)) return result;
  const chunks: unknown[] = [];
  const iterator = result[Symbol.asyncIterator]();
  for (let step = await iterator.next(); ; step = await iterator.next()) {
    if (step.done)
      return step.value === undefined && chunks.length ? chunks : step.value;
    chunks.push(step.value);
  }
};

// Classic's streaming caller asks with `stream: true` and reads server-sent events: each chunk, then the result.
const streamed = (result: unknown) => {
  const encoder = new TextEncoder();
  const event = (name: string, data: unknown) =>
    encoder.encode('event: ' + name + '\ndata: ' + JSON.stringify(data ?? null) + '\n\n');
  const body = new ReadableStream({
    async start(controller) {
      try {
        if (isStream(result)) {
          const iterator = result[Symbol.asyncIterator]();
          let step = await iterator.next();
          for (; !step.done; step = await iterator.next())
            controller.enqueue(event('data', step.value));
          // What the function returned, which the caller's `result` waits on.
          controller.enqueue(event('result', step.value));
        } else controller.enqueue(event('result', result));
      } catch {
        controller.enqueue(
          event('error', { statusCode: 500, error: 'Internal Server Error', message: 'Internal Server Error' }),
        );
      }
      controller.enqueue(event('done', null));
      controller.close();
    },
  });
  return new Response(body, {
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
  });
};

/** POST runs the function the URL names on the body's `inputs`, through that function's own access and validator. */
export const classicHandlers = (functions: Record<string, ServerFunction>) => ({
  POST: async ({
    request,
    params,
  }: {
    request: Request;
    params: { endpoint: string };
  }) => {
    const fn = Object.hasOwn(functions, params.endpoint)
      ? functions[params.endpoint]
      : undefined;
    if (!fn) return failed(404, 'Not Found');
    let body: { inputs?: unknown; stream?: unknown } | null | undefined;
    try {
      const text = await request.text();
      body = text.trim() ? JSON.parse(text) : undefined;
    } catch {
      return failed(400, 'The body is not JSON');
    }
    // As classic ran a call with no inputs: on an empty object, which the function's fields read as missing.
    const answer = await fn({ data: (body?.inputs ?? {}) as never });
    if (body?.stream === true) return streamed(answer);
    const result = await settled(answer);
    // As classic's res.json(undefined): an empty body.
    return result === undefined
      ? new Response(null, { headers: { 'content-type': 'application/json' } })
      : Response.json(result);
  },
  OPTIONS: () =>
    new Response(null, {
      status: 204,
      headers: {
        ...CORS,
        'access-control-allow-methods': 'POST',
        'access-control-allow-headers': 'content-type',
      },
    }),
  ANY: () =>
    failed(405, 'App endpoints accept POST only.', { allow: 'POST' }),
});
