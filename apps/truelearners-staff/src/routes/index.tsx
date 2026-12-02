import { createFileRoute } from '@tanstack/react-router';
import App from '../App';

// Classic pages were written for the browser alone, so this one renders there; data-only lets a loader read on the server.
export const Route = createFileRoute('/')({ ssr: 'data-only', component: App });
