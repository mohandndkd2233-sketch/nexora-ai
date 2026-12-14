// Authorization boundary for Smart Actions V2.
// The verifier and account reader must be implemented by the server runtime.
// Never accept a tenant UID from request JSON, query parameters, or the browser.

export async function authorizeSmartActionActor({ authorizationHeader, verifyIdToken, getMerchantAccount }) {
  if (typeof authorizationHeader !== "string" || !authorizationHeader.startsWith("Bearer ")) {
    return denied("missing_bearer_token");
  }

  const idToken = authorizationHeader.slice(7).trim();
  if (!idToken) return denied("missing_bearer_token");

  if (typeof verifyIdToken !== "function" || typeof getMerchantAccount !== "function") {
    return denied("authorization_adapter_unavailable");
  }

  let identity;
  try {
    identity = await verifyIdToken(idToken);
  } catch {
    return denied("invalid_identity_token");
  }

  // UID comes exclusively from the verified identity token.
  const uid = identity?.uid;
  if (typeof uid !== "string" || !uid.trim()) {
    return denied("invalid_identity_token");
  }

  let account;
  try {
    account = await getMerchantAccount(uid);
  } catch {
    return denied("account_lookup_failed");
  }

  if (!account || account.uid !== uid) return denied("merchant_account_not_found");
  if (account.status !== "active") return denied("merchant_account_not_active");
  if (account.disabled === true) return denied("merchant_account_disabled");

  return {
    authorized: true,
    actorUid: uid,
    tenantUid: uid,
    actorEmail: identity.email || null
  };
}

function denied(reason) {
  return { authorized: false, reason };
}
