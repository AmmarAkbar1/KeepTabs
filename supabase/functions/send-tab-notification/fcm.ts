export interface FirebaseCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export interface FcmMessageInput {
  token: string;
  title: string;
  body: string;
  data: Record<string, string>;
  tag: string;
}

export type FcmSendResult =
  | { ok: true }
  | { ok: false; invalidToken: boolean; status: number; error: string };

const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;

interface CachedToken {
  cacheKey: string;
  accessToken: string;
  expiresAtMs: number;
}

let cachedAccessToken: CachedToken | null = null;

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes =
    typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodePemPrivateKey(pem: string): ArrayBuffer {
  const normalized = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");

  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getGoogleAccessToken(
  creds: FirebaseCredentials
): Promise<string> {
  const cacheKey = `${creds.projectId}:${creds.clientEmail}`;
  const now = Date.now();

  if (
    cachedAccessToken &&
    cachedAccessToken.cacheKey === cacheKey &&
    now < cachedAccessToken.expiresAtMs - TOKEN_REFRESH_MARGIN_MS
  ) {
    return cachedAccessToken.accessToken;
  }

  const iat = Math.floor(now / 1000);
  const exp = iat + 3600;

  const headerSegment = base64UrlEncode(
    JSON.stringify({ alg: "RS256", typ: "JWT" })
  );
  const payloadSegment = base64UrlEncode(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: FCM_SCOPE,
      aud: OAUTH_TOKEN_URL,
      iat,
      exp,
    })
  );
  const signingInput = `${headerSegment}.${payloadSegment}`;

  const keyData = decodePemPrivateKey(creds.privateKey);
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    keyData,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signatureBuffer = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );
  const signatureSegment = base64UrlEncode(new Uint8Array(signatureBuffer));
  const assertion = `${signingInput}.${signatureSegment}`;

  const tokenResponse = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });

  if (!tokenResponse.ok) {
    const errorText = await tokenResponse.text();
    throw new Error(
      `Failed to obtain Google OAuth2 access token (${tokenResponse.status}): ${errorText}`
    );
  }

  const tokenJson = (await tokenResponse.json()) as {
    access_token?: string;
    expires_in?: number;
  };

  if (!tokenJson.access_token) {
    throw new Error("Google OAuth2 response did not contain access_token");
  }

  const expiresInSec = Number(tokenJson.expires_in) || 3600;
  cachedAccessToken = {
    cacheKey,
    accessToken: tokenJson.access_token,
    expiresAtMs: now + expiresInSec * 1000,
  };

  return cachedAccessToken.accessToken;
}

function isInvalidTokenError(status: number, responseText: string): boolean {
  if (status === 404) {
    return true;
  }

  try {
    const parsed = JSON.parse(responseText) as {
      error?: {
        status?: string;
        message?: string;
        details?: Array<{ errorCode?: string }>;
      };
    };

    const errorCode = parsed.error?.details?.find((d) => d.errorCode)?.errorCode;
    const message = parsed.error?.message || "";

    if (errorCode === "UNREGISTERED") {
      return true;
    }

    if (
      errorCode === "INVALID_ARGUMENT" &&
      message.toLowerCase().includes("registration token")
    ) {
      return true;
    }
  } catch {
    if (responseText.includes("UNREGISTERED")) {
      return true;
    }
  }

  return false;
}

/**
 * Sends a single Android push notification using the FCM HTTP v1 API.
 */
export async function sendFcmMessage(
  creds: FirebaseCredentials,
  messageInput: FcmMessageInput
): Promise<FcmSendResult> {
  const accessToken = await getGoogleAccessToken(creds);
  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(
    creds.projectId
  )}/messages:send`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: {
        token: messageInput.token,
        notification: {
          title: messageInput.title,
          body: messageInput.body,
        },
        data: messageInput.data,
        android: {
          priority: "high",
          notification: {
            channel_id: "keeptabs_tab_requests",
            tag: messageInput.tag,
          },
        },
      },
    }),
  });

  if (response.ok) {
    return { ok: true };
  }

  const responseText = await response.text();
  return {
    ok: false,
    invalidToken: isInvalidTokenError(response.status, responseText),
    status: response.status,
    error: responseText,
  };
}
