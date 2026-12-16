# BatteryPool Mail Assistant

The existing portal serves **My Assistant** at `/assistant`. Employees search Gmail, read conversations, summarize threads, draft replies and send reviewed messages. Connecting Gmail requires an exact match to the email on the signed-in Cognito account.

## Configure staging

1. In a Google Cloud project owned by your Workspace organization, enable Gmail API. Use an internal OAuth consent configuration and create a web application OAuth client. Register the exact frontend URL ending in `/assistant` as an authorized redirect URI. For the production portal that is `https://llm.batterypool.com/assistant`. Add `gmail.readonly` and `gmail.send` and make the OAuth client available to the pilot users under Workspace app access controls.
2. In the account and region hosting the existing Bedrock Chat stack, create an AWS Secrets Manager secret using the default Secrets Manager encryption key. Use these JSON keys.

   | Key | Setting |
   | --- | --- |
   | `clientId` | Google OAuth web client ID |
   | `clientSecret` | Google OAuth web client secret |
   | `redirectUri` | Exact registered frontend URL |
   | `workspaceDomain` | `batterypool.com` |
   | `modelId` | Bedrock model ID or inference profile ID that passes a Converse smoke test in the portal's Bedrock region |

3. Verify permitted inference geography and data retention for the selected Bedrock model and profile. Review the account's Bedrock model invocation logging before enabling mailbox access. Prompt and response logging can include email text. Disable content logging for the environment that processes Gmail data. The application stores connection tokens, temporary OAuth state and send request IDs in an encrypted DynamoDB table. Email content is retrieved on demand.
4. Deploy through the portal's existing CDK flow with its current environment parameters and add `-c mailAssistantSecretName=<secret-name>`. Keep that context value in the deployment configuration for subsequent deploys. Synthesize and review the diff before deploying. The feature stays dormant when the context value is omitted. A rotated secret takes effect when the Lambda execution environment is recycled.

## Pilot smoke test

Use a Workspace test mailbox with synthetic threads. Connect it from the matching portal account. Search for an older message, open the result, summarize it, draft a reply, edit the text, then click **Send from Gmail** to a test recipient you control. Verify the reply lands in the original Gmail thread and in Sent. Try opening the same thread ID from a different portal account and verify Gmail access is scoped to that account. Disconnect and verify subsequent search requires a new connection.

A thread that changed since it was opened must be reopened before replying. If Gmail's delivery response times out, check the work account's Sent folder before trying again. The app reserves an individual send request ID before calling Gmail to prevent a duplicate on retry.

The pilot supports text messages and reads recent inline text from long threads for inference. Use Gmail for attachments or the complete conversation history. Inbox-wide background triage, scheduled reminders, archive and label changes are future work.
