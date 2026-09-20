import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { SecretsManagerClient, GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";
import { SECRET_NAME } from "./scripts/constants.js";

// Runs once before the whole suite: signs in the seeded test admin account
// (e2e/scripts/seed-test-admin.ts) via Cognito's USER_PASSWORD_AUTH flow
// against the test-only TestClient (infra/lib/constructs/auth.ts), getting
// a real ID token the API Gateway JWT authorizer will accept exactly like
// one from the real Google sign-in flow. Written to .auth/admin.json
// (gitignored) for tests/*.spec.ts to inject into sessionStorage.
export default async function globalSetup() {
  const region = process.env.AWS_REGION ?? "ca-central-1";
  const clientId = process.env.E2E_TEST_CLIENT_ID;
  if (!clientId) {
    throw new Error(
      "E2E_TEST_CLIENT_ID is required - it's the TestClientId stack output from `cdk deploy` " +
        "(infra/lib/philosophy-stack.ts)",
    );
  }

  const secrets = new SecretsManagerClient({ region });
  const secret = await secrets.send(new GetSecretValueCommand({ SecretId: SECRET_NAME }));
  const { username, password } = JSON.parse(secret.SecretString ?? "{}") as {
    username: string;
    password: string;
  };
  if (!username || !password) {
    throw new Error(
      `Secret ${SECRET_NAME} is missing username/password - run \`npm run seed --workspace e2e\` first`,
    );
  }

  const cognito = new CognitoIdentityProviderClient({ region });
  const auth = await cognito.send(
    new InitiateAuthCommand({
      AuthFlow: "USER_PASSWORD_AUTH",
      ClientId: clientId,
      AuthParameters: { USERNAME: username, PASSWORD: password },
    }),
  );
  const idToken = auth.AuthenticationResult?.IdToken;
  const accessToken = auth.AuthenticationResult?.AccessToken;
  if (!idToken || !accessToken) throw new Error("Cognito did not return tokens for the test admin account");

  const authDir = path.join(import.meta.dirname, ".auth");
  await mkdir(authDir, { recursive: true });
  await writeFile(path.join(authDir, "admin.json"), JSON.stringify({ idToken, accessToken }), "utf-8");
}
