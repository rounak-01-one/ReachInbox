/** Server limits the UI must not hard-code (GET /api/limits). */
export interface LimitsResponse {
  minSendIntervalMs: number;
  maxEmailsPerHourPerSender: number;
  maxRecipientsPerCampaign: number;
  maxDelaySeconds: number;
}
