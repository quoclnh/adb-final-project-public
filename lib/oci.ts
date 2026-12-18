
import "server-only";

import * as common from "oci-common";
import * as objectStorage from "oci-objectstorage";

const privateKey = Buffer.from(
  process.env.OCI_PRIVATE_KEY_BASE64!,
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

export const objectStorageClient =
  new objectStorage.ObjectStorageClient({
    authenticationDetailsProvider: provider,
  });
