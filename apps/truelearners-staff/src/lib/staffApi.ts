import * as endpoints from 'zitejs/api';
import { getEntraToken } from './entraClient';

export type { CreateMoodleTestUserOutputType, GetAttendanceRosterOutputType, GetAuditLogsOutputType, GetCommunicationDataOutputType, GetEmailTemplateOutputType, GetEnrollmentAccessOutputType, GetMoodleSetupStatusOutputType, GetParentInboxOutputType, GetStaffDataOutputType, GetStaffRolesOutputType, ImportCsvOutputType, SaveStaffRoleOutputType, SyncAgreementFilesOutputType, SyncMoodleRosterOutputType } from 'zitejs/api';

type Caller = (input: any) => Promise<any>;
type Input<T extends Caller> = Omit<Parameters<T>[0], 'entraToken'>;
async function call<T extends Caller>(endpoint: T, input: Input<T>): Promise<Awaited<ReturnType<T>>> {
  const entraToken = await getEntraToken();
  return endpoint({ ...input, entraToken } as Parameters<T>[0]);
}
export const createMoodleTestUser = (input: Input<typeof endpoints.createMoodleTestUser>) => call(endpoints.createMoodleTestUser, input);
export const deleteRegistration = (input: Input<typeof endpoints.deleteRegistration>) => call(endpoints.deleteRegistration, input);
export const getAttendanceRoster = (input: Input<typeof endpoints.getAttendanceRoster>) => call(endpoints.getAttendanceRoster, input);
export const getAuditLogs = (input: Input<typeof endpoints.getAuditLogs>) => call(endpoints.getAuditLogs, input);
export const getCommunicationData = (input: Input<typeof endpoints.getCommunicationData>) => call(endpoints.getCommunicationData, input);
export const getEmailTemplate = (input: Input<typeof endpoints.getEmailTemplate>) => call(endpoints.getEmailTemplate, input);
export const getEnrollmentAccess = (input: Input<typeof endpoints.getEnrollmentAccess>) => call(endpoints.getEnrollmentAccess, input);
export const getMoodleSetupStatus = (input: Input<typeof endpoints.getMoodleSetupStatus>) => call(endpoints.getMoodleSetupStatus, input);
export const getStaffData = (input: Input<typeof endpoints.getStaffData>) => call(endpoints.getStaffData, input);
export const linkParentAccount = (input: Input<typeof endpoints.linkParentAccount>) => call(endpoints.linkParentAccount, input);
export const getStaffRoles = (input: Input<typeof endpoints.getStaffRoles>) => call(endpoints.getStaffRoles, input);
export const importCsv = (input: Input<typeof endpoints.importCsv>) => call(endpoints.importCsv, input);
export const recordStaffAccess = (input: Input<typeof endpoints.recordStaffAccess>) => call(endpoints.recordStaffAccess, input);
export const revokeEnrollmentAccess = (input: Input<typeof endpoints.revokeEnrollmentAccess>) => call(endpoints.revokeEnrollmentAccess, input);
export const saveAttendance = (input: Input<typeof endpoints.saveAttendance>) => call(endpoints.saveAttendance, input);
export const saveCommunicationTemplate = (input: Input<typeof endpoints.saveCommunicationTemplate>) => call(endpoints.saveCommunicationTemplate, input);
export const saveCourse = (input: Input<typeof endpoints.saveCourse>) => call(endpoints.saveCourse, input);
export const saveEmailTemplate = (input: Input<typeof endpoints.saveEmailTemplate>) => call(endpoints.saveEmailTemplate, input);
export const saveEnrollmentAccess = (input: Input<typeof endpoints.saveEnrollmentAccess>) => call(endpoints.saveEnrollmentAccess, input);
export const saveStaffRole = (input: Input<typeof endpoints.saveStaffRole>) => call(endpoints.saveStaffRole, input);
export const sendCommunication = (input: Input<typeof endpoints.sendCommunication>) => call(endpoints.sendCommunication, input);
export const syncMoodleRoster = (input: Input<typeof endpoints.syncMoodleRoster>) => call(endpoints.syncMoodleRoster, input);
export const testEmailTemplate = (input: Input<typeof endpoints.testEmailTemplate>) => call(endpoints.testEmailTemplate, input);
export const addLearnerFile = (input: Input<typeof endpoints.addLearnerFile>) => call(endpoints.addLearnerFile, input);
export const updateLearner = (input: Input<typeof endpoints.updateLearner>) => call(endpoints.updateLearner, input);
export const updateLmsStatus = (input: Input<typeof endpoints.updateLmsStatus>) => call(endpoints.updateLmsStatus, input);
export const updateRegistration = (input: Input<typeof endpoints.updateRegistration>) => call(endpoints.updateRegistration, input);
export const getParentInbox = (input: Input<typeof endpoints.getParentInbox>) => call(endpoints.getParentInbox, input);
export const replyToParentConversation = (input: Input<typeof endpoints.replyToParentConversation>) => call(endpoints.replyToParentConversation, input);
export const updateParentConversation = (input: Input<typeof endpoints.updateParentConversation>) => call(endpoints.updateParentConversation, input);
export const syncAgreementFiles = (input: Input<typeof endpoints.syncAgreementFiles>) => call(endpoints.syncAgreementFiles, input);
