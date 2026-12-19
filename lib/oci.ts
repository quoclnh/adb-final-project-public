import "server-only";

import * as common from "oci-common";
import * as objectStorage from "oci-objectstorage";

let client: objectStorage.ObjectStorageClient | undefined;

// Built on first use, not at import: a missing OCI variable then fails only the
// upload or download that needs it, not every route that imports this file
// (and not `next build`).
export function getObjectStorageClient() {
  if (client) return client;

  const privateKey = Buffer.from(
    process.env.OCI_PRIVATE_KEY_BASE64 ?? "",
    "base64"
  ).toString("utf-8");

  const provider = new common.SimpleAuthenticationDetailsProvider(
    process.env.OCI_TENANCY_OCID!,
    process.env.OCI_USER_OCID!,
    process.env.OCI_FINGERPRINT!,
    privateKey,
    undefined,
    common.Region.fromRegionId(process.env.OCI_REGION!)
  );

  client = new objectStorage.ObjectStorageClient({
    authenticationDetailsProvider: provider,
  });
  return client;
}
