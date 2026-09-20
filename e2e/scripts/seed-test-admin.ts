// One-off / idempotent seed script for the e2e/ test fixture account.
//   USER_POOL_ID=... npx tsx scripts/seed-test-admin.ts
// Creates (or resets) a Cognito user with a real password (via the
// USER_PASSWORD_AUTH-only TestClient - see infra/lib/constructs/auth.ts),
// adds it to the Admins group, and stores its password in Secrets Manager
// so it's never printed, logged, or committed anywhere. global-setup.ts
// reads it back from there at test-run time.
import { randomBytes } from "node:crypto";
import {
  CognitoIdentityProviderClient,
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  AdminAddUserToGroupCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import {
  SecretsManagerClient,
  CreateSecretCommand,
  PutSecretValueCommand,
  ResourceExistsException,
} from "@aws-sdk/client-secrets-manager";
import { SECRET_NAME, TEST_USERNAME } from "./constants.js";

function generatePassword(): string {
  // Guarantees Cognito's default password policy (min length 8, upper,
  // lower, digit, symbol) rather than hoping a fully random string
  // happens to include all four categories.
  const lower = "abcdefghijklmnopqrstuvwxyz";
  const upper = lower.toUpperCase();
  const digits = "0123456789";
  const symbols = "!@#$%^&*()-_=+";
  const pick = (chars: string) => chars[randomBytes(1)[0] % chars.length];
  const required = [pick(lower), pick(upper), pick(digits), pick(symbols)];
  const all = lower + upper + digits + symbols;
  const rest = Array.from({ length: 16 }, () => pick(all));
  return [...required, ...rest].sort(() => randomBytes(1)[0] - 128).join("");
}

async function main() {
  const userPoolId = process.env.USER_POOL_ID;
  if (!userPoolId) throw new Error("USER_POOL_ID is required");
  const region = process.env.AWS_REGION ?? "ca-central-1";

  const cognito = new CognitoIdentityProviderClient({ region });
  const secrets = new SecretsManagerClient({ region });
  const password = generatePassword();

  try {
    await cognito.send(
      new AdminCreateUserCommand({
        UserPoolId: userPoolId,
        Username: TEST_USERNAME,
        UserAttributes: [
          { Name: "email", Value: TEST_USERNAME },
          { Name: "email_verified", Value: "true" },
          { Name: "given_name", Value: "E2E" },
          { Name: "family_name", Value: "Admin" },
        ],
        MessageAction: "SUPPRESS",
      }),
    );
    console.log(`Created Cognito user ${TEST_USERNAME}`);
  } catch (err) {
    if (!(err instanceof Error) || err.name !== "UsernameExistsException") throw err;
    console.log(`Cognito user ${TEST_USERNAME} already exists - resetting its password`);
  }

  await cognito.send(
    new AdminSetUserPasswordCommand({
      UserPoolId: userPoolId,
      Username: TEST_USERNAME,
      Password: password,
      Permanent: true,
    }),
  );

  await cognito.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: userPoolId,
      Username: TEST_USERNAME,
      GroupName: "Admins",
    }),
  );
  console.log("Added to the Admins group");

  const secretValue = JSON.stringify({ username: TEST_USERNAME, password });
  try {
    await secrets.send(
      new CreateSecretCommand({
        Name: SECRET_NAME,
        Description: "e2e/ Playwright test admin account - see e2e/scripts/seed-test-admin.ts",
        SecretString: secretValue,
      }),
    );
    console.log(`Created secret ${SECRET_NAME}`);
  } catch (err) {
    if (!(err instanceof ResourceExistsException)) throw err;
    await secrets.send(new PutSecretValueCommand({ SecretId: SECRET_NAME, SecretString: secretValue }));
    console.log(`Updated secret ${SECRET_NAME}`);
  }

  console.log("\nDone. Password is stored only in Secrets Manager, never printed here.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
