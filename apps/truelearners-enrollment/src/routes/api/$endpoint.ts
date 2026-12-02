import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { classicAnswers, classicHandlers } from '../../lib/classicApi';
import { createAgreementSession } from '../../functions/createAgreementSession.functions';
import { createFamilyPortalSession } from '../../functions/createFamilyPortalSession.functions';
import { getAgreementSession } from '../../functions/getAgreementSession.functions';
import { getCourses } from '../../functions/getCourses.functions';
import { getFamilyData } from '../../functions/getFamilyData.functions';
import { getSavedFamily } from '../../functions/getSavedFamily.functions';
import { linkSavedFamily } from '../../functions/linkSavedFamily.functions';
import { markConversationRead } from '../../functions/markConversationRead.functions';
import { replyToConversation } from '../../functions/replyToConversation.functions';
import { reportAbsence } from '../../functions/reportAbsence.functions';
import { sendParentMessage } from '../../functions/sendParentMessage.functions';
import { signAgreementSession } from '../../functions/signAgreementSession.functions';
import { signInWithMoodle } from '../../functions/signInWithMoodle.functions';
import { submitEnrollment } from '../../functions/submitEnrollment.functions';
import { testPortalHealth } from '../../functions/testPortalHealth.functions';
import { updateFamily } from '../../functions/updateFamily.functions';
import { updateLearner } from '../../functions/updateLearner.functions';
import { uploadStudentFile } from '../../functions/uploadStudentFile.functions';

// Classic's /api/<id> URLs, for callers outside the app. Outside callers reach the publicFn ones; a signedInFn
// answers only the app's own pages. Delete this file and src/lib/classicApi.ts once nothing calls them.
const functions = {
  createAgreementSession,
  createFamilyPortalSession,
  getAgreementSession,
  getCourses,
  getFamilyData,
  getSavedFamily,
  linkSavedFamily,
  markConversationRead,
  replyToConversation,
  reportAbsence,
  sendParentMessage,
  signAgreementSession,
  signInWithMoodle,
  submitEnrollment,
  testPortalHealth,
  updateFamily,
  updateLearner,
  uploadStudentFile,
};

export const Route = createFileRoute('/api/$endpoint')({
  // The browser's bundle keeps staticData, and with it these functions, which is what keeps them in the build.
  staticData: { description: "Classic's /api/<id> URLs", classicApi: Object.keys(functions) },
  server: {
    middleware: [classicAnswers, anyone],
    handlers: classicHandlers(functions),
  },
});
