import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { classicAnswers, classicHandlers } from '../../lib/classicApi';
import { addLearnerFile } from '../../functions/addLearnerFile.functions';
import { createMoodleTestUser } from '../../functions/createMoodleTestUser.functions';
import { deleteRegistration } from '../../functions/deleteRegistration.functions';
import { getAttendanceRoster } from '../../functions/getAttendanceRoster.functions';
import { getAuditLogs } from '../../functions/getAuditLogs.functions';
import { getCommunicationData } from '../../functions/getCommunicationData.functions';
import { getEmailTemplate } from '../../functions/getEmailTemplate.functions';
import { getEnrollmentAccess } from '../../functions/getEnrollmentAccess.functions';
import { getMoodleSetupStatus } from '../../functions/getMoodleSetupStatus.functions';
import { getParentInbox } from '../../functions/getParentInbox.functions';
import { getStaffData } from '../../functions/getStaffData.functions';
import { getStaffRoles } from '../../functions/getStaffRoles.functions';
import { importCsv } from '../../functions/importCsv.functions';
import { linkParentAccount } from '../../functions/linkParentAccount.functions';
import { recordStaffAccess } from '../../functions/recordStaffAccess.functions';
import { replyToParentConversation } from '../../functions/replyToParentConversation.functions';
import { revokeEnrollmentAccess } from '../../functions/revokeEnrollmentAccess.functions';
import { saveAttendance } from '../../functions/saveAttendance.functions';
import { saveCommunicationTemplate } from '../../functions/saveCommunicationTemplate.functions';
import { saveCourse } from '../../functions/saveCourse.functions';
import { saveEmailTemplate } from '../../functions/saveEmailTemplate.functions';
import { saveEnrollmentAccess } from '../../functions/saveEnrollmentAccess.functions';
import { saveStaffRole } from '../../functions/saveStaffRole.functions';
import { sendCommunication } from '../../functions/sendCommunication.functions';
import { syncAgreementFiles } from '../../functions/syncAgreementFiles.functions';
import { syncMoodleRoster } from '../../functions/syncMoodleRoster.functions';
import { testEmailTemplate } from '../../functions/testEmailTemplate.functions';
import { updateLearner } from '../../functions/updateLearner.functions';
import { updateLmsStatus } from '../../functions/updateLmsStatus.functions';
import { updateParentConversation } from '../../functions/updateParentConversation.functions';
import { updateRegistration } from '../../functions/updateRegistration.functions';

// Classic's /api/<id> URLs, for callers outside the app. Outside callers reach the publicFn ones; a signedInFn
// answers only the app's own pages. Delete this file and src/lib/classicApi.ts once nothing calls them.
const functions = {
  addLearnerFile,
  createMoodleTestUser,
  deleteRegistration,
  getAttendanceRoster,
  getAuditLogs,
  getCommunicationData,
  getEmailTemplate,
  getEnrollmentAccess,
  getMoodleSetupStatus,
  getParentInbox,
  getStaffData,
  getStaffRoles,
  importCsv,
  linkParentAccount,
  recordStaffAccess,
  replyToParentConversation,
  revokeEnrollmentAccess,
  saveAttendance,
  saveCommunicationTemplate,
  saveCourse,
  saveEmailTemplate,
  saveEnrollmentAccess,
  saveStaffRole,
  sendCommunication,
  syncAgreementFiles,
  syncMoodleRoster,
  testEmailTemplate,
  updateLearner,
  updateLmsStatus,
  updateParentConversation,
  updateRegistration,
};

export const Route = createFileRoute('/api/$endpoint')({
  // The browser's bundle keeps staticData, and with it these functions, which is what keeps them in the build.
  staticData: { description: "Classic's /api/<id> URLs", classicApi: Object.keys(functions) },
  server: {
    middleware: [classicAnswers, anyone],
    handlers: classicHandlers(functions),
  },
});
