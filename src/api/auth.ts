import { AuthenticationDetails, CognitoUser, CognitoUserPool } from "amazon-cognito-identity-js";

export const IS_COGNITO =
  import.meta.env.VITE_AUTH_MODE === "cognito" ||
  Boolean(import.meta.env.VITE_COGNITO_USER_POOL_ID && import.meta.env.VITE_COGNITO_CLIENT_ID);

let poolInstance: CognitoUserPool | null = null;

function getPool(): CognitoUserPool {
  if (!poolInstance) {
    const userPoolId = (import.meta.env.VITE_COGNITO_USER_POOL_ID as string | undefined)?.trim();
    const clientId = (import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined)?.trim();
    if (!userPoolId || !clientId) {
      throw new Error("Chưa cấu hình VITE_COGNITO_USER_POOL_ID và VITE_COGNITO_CLIENT_ID cho Cognito.");
    }
    poolInstance = new CognitoUserPool({
      UserPoolId: userPoolId,
      ClientId: clientId,
    });
  }
  return poolInstance;
}

const MESSAGES: Record<string, string> = {
  UsernameExistsException: "Email này đã được đăng ký. Hãy đăng nhập, hoặc chọn \"Đã có mã? Nhập mã\" nếu chưa xác nhận.",
  InvalidPasswordException: "Mật khẩu chưa đạt chính sách của hệ thống (thường cần chữ hoa, chữ thường, số và ký tự đặc biệt).",
  InvalidParameterException: "Thông tin chưa hợp lệ. Hãy kiểm tra lại email và mật khẩu.",
  CodeMismatchException: "Mã xác nhận không đúng.",
  ExpiredCodeException: "Mã đã hết hạn. Hãy yêu cầu mã mới.",
  LimitExceededException: "Bạn thử quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.",
  TooManyRequestsException: "Bạn thử quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.",
  TooManyFailedAttemptsException: "Bạn nhập sai quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.",
  UserNotConfirmedException: "Tài khoản chưa xác nhận email. Mở Đăng ký rồi chọn \"Đã có mã? Nhập mã\".",
  NotAuthorizedException: "Email hoặc mật khẩu không đúng.",
  UserNotFoundException: "Không tìm thấy tài khoản.",
  CodeDeliveryFailureException: "Không gửi được mã tới email này.",
  NetworkError: "Mất kết nối. Hãy thử lại.",
};

function fail(error: unknown): Error {
  const e = error as { code?: string; name?: string; message?: string } | undefined;
  const key = e?.code || e?.name || "";
  const wrapped = new Error(MESSAGES[key] || e?.message || "Không thực hiện được yêu cầu.") as Error & { code?: string };
  wrapped.code = key;
  return wrapped;
}

export function cognitoSignUp(email: string, password: string) {
  return new Promise<void>((resolve, reject) =>
    getPool().signUp(email.trim(), password, [], [], (err) => (err ? reject(fail(err)) : resolve())));
}

export function cognitoConfirm(email: string, code: string) {
  return new Promise<void>((resolve, reject) =>
    new CognitoUser({ Username: email.trim(), Pool: getPool() }).confirmRegistration(code.trim(), true, (err) =>
      (err ? reject(fail(err)) : resolve())));
}

export function cognitoResendCode(email: string) {
  return new Promise<void>((resolve, reject) =>
    new CognitoUser({ Username: email.trim(), Pool: getPool() }).resendConfirmationCode((err) =>
      (err ? reject(fail(err)) : resolve())));
}

export function cognitoLogin(email: string, password: string) {
  const cleanEmail = email.trim();
  const user = new CognitoUser({ Username: cleanEmail, Pool: getPool() });
  return new Promise<string>((resolve, reject) =>
    user.authenticateUser(new AuthenticationDetails({ Username: cleanEmail, Password: password }), {
      onSuccess: (s) => {
        try { localStorage.setItem("lingualive-last-email", cleanEmail.toLowerCase()); } catch { /* ignore */ }
        resolve(s.getIdToken()?.getJwtToken() || s.getAccessToken().getJwtToken());
      },
      onFailure: (e) => reject(fail(e)),
      newPasswordRequired: () => reject(new Error("Tài khoản cần đổi mật khẩu lần đầu.")),
    }));
}

export function cognitoAccessToken() {
  const user = getPool().getCurrentUser();
  return new Promise<string | null>((resolve) => {
    if (!user) return resolve(null);
    user.getSession((err: Error | null, session: any) =>
      resolve(err || !session?.isValid() ? null : (session.getIdToken()?.getJwtToken() || session.getAccessToken().getJwtToken())));
  });
}

export function cognitoLogout() {
  getPool().getCurrentUser()?.signOut();
}

export function tokenClaims(jwt: string): { exp?: number; email?: string; name?: string; sub?: string } {
  try {
    const base64 = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(
      atob(base64)
        .split("")
        .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
        .join(""),
    );
    return JSON.parse(json);
  } catch {
    return {};
  }
}

export function tokenExpiry(jwt: string): number {
  return tokenClaims(jwt).exp || 0;
}

export function cognitoForgotPassword(email: string) {
  const user = new CognitoUser({ Username: email.trim(), Pool: getPool() });
  return new Promise<void>((resolve, reject) =>
    user.forgotPassword({
      onSuccess: () => resolve(),
      onFailure: (e) => reject(fail(e)),
      inputVerificationCode: () => resolve(),
    }));
}

export function cognitoConfirmPassword(email: string, code: string, newPassword: string) {
  const user = new CognitoUser({ Username: email.trim(), Pool: getPool() });
  return new Promise<void>((resolve, reject) =>
    user.confirmPassword(code.trim(), newPassword, {
      onSuccess: () => resolve(),
      onFailure: (e) => reject(fail(e)),
    }));
}

export function cognitoChangePassword(oldPassword: string, newPassword: string) {
  const user = getPool().getCurrentUser();
  return new Promise<void>((resolve, reject) => {
    if (!user) return reject(new Error("Phiên đăng nhập đã hết hạn."));
    user.getSession((err: Error | null) => {
      if (err) return reject(fail(err));
      user.changePassword(oldPassword, newPassword, (e) => (e ? reject(fail(e)) : resolve()));
    });
  });
}

export function cognitoGlobalSignOut() {
  const user = getPool().getCurrentUser();
  return new Promise<void>((resolve, reject) => {
    if (!user) return resolve();
    user.getSession((err: Error | null) => {
      if (err) { user.signOut(); return resolve(); }
      user.globalSignOut({
        onSuccess: () => { user.signOut(); resolve(); },
        onFailure: (e) => reject(fail(e)),
      });
    });
  });
}

type AuthResult = { signed_out?: boolean; accepted?: boolean; delivery_mode?: string };

/** Maps the action names used by AccountPanels to Cognito calls. */
export async function cognitoAuthAction(action: string, body: unknown): Promise<AuthResult> {
  const b = (body || {}) as Record<string, string>;
  switch (action) {
    case "signup/confirm":
      await cognitoConfirm(b.email, b.code); return { accepted: true };
    case "signup/resend":
      await cognitoResendCode(b.email); return { accepted: true, delivery_mode: "cognito" };
    case "password/forgot":
      await cognitoForgotPassword(b.email); return { accepted: true, delivery_mode: "cognito" };
    case "password/reset":
      await cognitoConfirmPassword(b.email, b.code, b.password); return { accepted: true };
    case "password/change":
      await cognitoChangePassword(b.current_password, b.password); return { accepted: true };
    case "logout-all":
      await cognitoGlobalSignOut(); return { signed_out: true };
    default:
      throw new Error("Chức năng này chưa hỗ trợ ở chế độ Cognito.");
  }
}
