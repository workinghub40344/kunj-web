/**
 * Reads the admin JWT token stored by AdminLogin (/admin) in localStorage.
 * Keeps admin endpoints strictly isolated from Google customer sessions.
 */
export function getAdminToken(): string | null {
  try {
    const raw = localStorage.getItem("adminInfo");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.token === "string" && parsed.token.length > 0
      ? parsed.token
      : null;
  } catch {
    return null;
  }
}

export function getAdminAuthHeaders(): Record<string, string> {
  const token = getAdminToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}
