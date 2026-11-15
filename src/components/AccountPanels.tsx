import { useState } from "react";
import AppDialog from "./AppDialog";
import { IS_COGNITO } from "../api/auth";

export type UserProfile = { name: string; email: string; timezone: string; learningLanguage: string };
export type AccountView = "profile" | "settings" | "signup" | "confirm-signup" | "reset-password" | "verify-email" | "change-password" | "change-email";
type AuthAction = (action: string, body?: unknown) => Promise<{ signed_out?: boolean; accepted?: boolean; delivery_mode?: string }>;
type Props = {
  view: AccountView;
  profile: UserProfile;
  initialEmail?: string;
  onConfirmedEmail?: (email: string) => void;
  onClose: () => void;
  onSave: (profile: UserProfile) => void | Promise<void>;
  connected?: boolean;
  emailVerified?: boolean;
  onNavigate?: (view: AccountView) => void;
  onAuthAction?: AuthAction;
  onRegister?: (name: string, email: string, password: string) => Promise<void>;
};

export default function AccountPanels({
  view,
  profile,
  initialEmail = "",
  onConfirmedEmail,
  onClose,
  onSave,
  connected = false,
  emailVerified = false,
  onNavigate,
  onAuthAction,
  onRegister,
}: Props) {
  const cognito = IS_COGNITO;
  const codeLength = cognito ? 6 : 8;
  const signupFlow = view === "signup" || view === "confirm-signup";
  const [complete, setComplete] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [step, setStep] = useState(view === "confirm-signup" ? 1 : 0);
  const [email, setEmail] = useState(initialEmail.trim());
  const [confirmEmail, setConfirmEmail] = useState(initialEmail.trim());
  const [editingEmail, setEditingEmail] = useState(!initialEmail.trim());
  const [codeValue, setCodeValue] = useState("");
  const [notice, setNotice] = useState(
    view === "confirm-signup"
      ? `Nhập địa chỉ email đã đăng ký và mã xác nhận gồm ${codeLength} chữ số đã nhận qua email.`
      : ""
  );

  const baseTitle = {
    profile: "Hồ sơ cá nhân",
    settings: "Cài đặt tài khoản",
    signup: "Đăng ký tài khoản",
    "confirm-signup": "Xác nhận mã đăng ký",
    "reset-password": "Đặt lại mật khẩu",
    "verify-email": "Xác nhận email",
    "change-password": "Đổi mật khẩu",
    "change-email": "Đổi email đăng nhập",
  }[view];
  const title = signupFlow && step === 1 ? "Xác nhận mã email đăng ký" : baseTitle;
  const codeFlow = ["reset-password", "verify-email", "change-email"].includes(view) || signupFlow;
  const passwordFields = (signupFlow && step === 0) || view === "change-password" || (view === "reset-password" && step === 1);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    const value = (key: string) => String(values.get(key) || "");
    setError("");
    setPending(true);
    try {
      if (passwordFields && value("password") !== value("confirmation")) {
        throw new Error("Hai mật khẩu chưa trùng nhau.");
      }
      if (signupFlow) {
        if (step === 1) {
          const address = (editingEmail ? confirmEmail : email || confirmEmail).trim();
          const cleanCode = (codeValue || value("code")).replace(/\D+/g, "");
          if (!address) throw new Error("Vui lòng nhập địa chỉ email đã đăng ký.");
          if (cleanCode.length < 6) throw new Error(`Vui lòng nhập đủ mã xác nhận (${codeLength} chữ số).`);
          if (connected && onAuthAction) {
            await onAuthAction("signup/confirm", { email: address, code: cleanCode });
          }
          setEmail(address);
          onConfirmedEmail?.(address);
          setComplete(true);
          return;
        }
        const address = (confirmEmail || value("email")).trim();
        const displayName = value("name").trim();
        if (connected && onRegister) {
          await onRegister(displayName, address, value("password"));
        }
        setEmail(address);
        setConfirmEmail(address);
        setEditingEmail(false);
        setCodeValue("");
        setStep(1);
        setNotice(
          cognito
            ? `Đã gửi mã xác nhận gồm ${codeLength} chữ số tới ${address}. Vui lòng kiểm tra hộp thư đến (và thư mục Spam / Quảng cáo) rồi nhập mã bên dưới.`
            : `Đã tạo tài khoản cho ${address} và gửi mã xác nhận (${codeLength} chữ số). Vui lòng nhập mã xác nhận để kích hoạt tài khoản.`
        );
        return;
      } else if (connected && onAuthAction && (codeFlow || view === "change-password")) {
        let action: string;
        let body: unknown;
        const cleanCode = (codeValue || value("code")).replace(/\D+/g, "");
        if (view === "reset-password") {
          action = step ? "password/reset" : "password/forgot";
          body = step ? { email, code: cleanCode, password: value("password") } : { email: value("email") };
        } else if (view === "verify-email") {
          action = step ? "verification/confirm" : "verification/request";
          body = step ? { code: cleanCode } : {};
        } else if (view === "change-email") {
          action = step ? "email/confirm" : "email/request";
          body = step ? { code: cleanCode } : { email: value("email"), password: value("current_password") };
        } else {
          action = "password/change";
          body = { current_password: value("current_password"), password: value("password") };
        }
        const result = await onAuthAction(action, body);
        if (codeFlow && step === 0) {
          setEmail(view === "verify-email" ? profile.email : value("email"));
          setCodeValue("");
          setStep(1);
          setNotice(
            result.delivery_mode === "local_mailbox"
              ? "Đang dùng hộp thư thử trên máy, chưa gửi ra email. Nếu địa chỉ phù hợp, mã gồm 8 số sẽ xuất hiện trong hộp thư và hết hạn sau 10 phút."
              : cognito
                ? `Nếu địa chỉ phù hợp, mã gồm ${codeLength} chữ số đã được gửi tới email. Kiểm tra cả thư mục thư rác.`
                : "Nếu địa chỉ phù hợp, bạn sẽ nhận được mã xác nhận."
          );
          return;
        }
      } else if (view === "profile" || view === "settings") {
        const name = String(values.get("name") || profile.name).trim();
        if (!name) throw new Error("Vui lòng nhập tên hiển thị.");
        await onSave({
          ...profile,
          name,
          email: String(values.get("email") || profile.email).trim(),
          timezone: String(values.get("timezone") || profile.timezone),
          learningLanguage: String(values.get("learningLanguage") || profile.learningLanguage),
        });
      }
      setComplete(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Chưa lưu được dữ liệu.");
    } finally {
      setPending(false);
    }
  };

  const resend = async () => {
    if (pending || view === "change-email") return;
    const address = (editingEmail ? confirmEmail : email || confirmEmail).trim();
    if (view !== "verify-email" && !address) {
      setError("Vui lòng nhập địa chỉ email để gửi lại mã.");
      return;
    }
    setPending(true);
    setError("");
    try {
      if (connected && onAuthAction) {
        let action: string;
        let body: unknown;
        if (signupFlow) {
          action = "signup/resend";
          body = { email: address };
        } else if (view === "verify-email") {
          action = "verification/request";
          body = {};
        } else {
          action = "password/forgot";
          body = { email: address };
        }
        await onAuthAction(action, body);
      }
      setNotice(`Đã gửi lại mã xác nhận mới tới ${view === "verify-email" ? profile.email : address}. Vui lòng kiểm tra email mới nhất.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Chưa yêu cầu được mã mới.");
    } finally {
      setPending(false);
    }
  };

  const description = signupFlow
    ? step === 1
      ? `Nhập mã xác nhận gồm ${codeLength} chữ số đã được gửi tới email của bạn để kích hoạt tài khoản.`
      : "Điền thông tin bên dưới. Hệ thống sẽ gửi một mã xác nhận tới email của bạn để kích hoạt tài khoản."
    : connected
      ? codeFlow
        ? "Xác nhận thông tin bằng mã dùng một lần."
        : "Cập nhật thông tin cá nhân và tùy chọn học tập của bạn."
      : "Bản xem trước; chưa đồng bộ với máy chủ.";

  const doneText = signupFlow
    ? `Xác thực email thành công! Tài khoản ${email || confirmEmail} đã được kích hoạt. Bạn có thể đăng nhập ngay bây giờ.`
    : connected
      ? view === "reset-password" || view === "change-password" || view === "change-email"
        ? "Đã cập nhật. Vui lòng đăng nhập lại."
        : "Đã lưu thay đổi."
      : "Đã hoàn tất thao tác trong bản xem trước.";

  const submitLabel = pending
    ? "Đang xử lý…"
    : signupFlow
      ? step === 1
        ? "Xác nhận mã & Kích hoạt"
        : "Tiếp tục & Nhận mã email"
      : codeFlow
        ? step
          ? "Xác nhận"
          : "Yêu cầu mã xác nhận"
        : "Lưu thay đổi";

  return (
    <AppDialog title={title} description={description} onClose={onClose}>
      {signupFlow && !complete && (
        <div className="app-signup-steps" aria-label="Các bước đăng ký tài khoản">
          <div className={`app-signup-step ${step === 0 ? "active" : "done"}`}>
            {step > 0 ? "✓ " : ""}1. Thông tin tài khoản
          </div>
          <div className={`app-signup-step ${step === 1 ? "active" : ""}`}>
            2. Nhập mã xác nhận email
          </div>
        </div>
      )}
      {complete ? (
        <div>
          <p className="app-notice app-notice-success" role="status">{doneText}</p>
          <div className="app-dialog-actions">
            <button className="app-btn app-btn-primary" onClick={onClose}>
              {signupFlow ? "Hoàn tất & Đăng nhập" : "Hoàn tất"}
            </button>
          </div>
        </div>
      ) : (
        <form className="app-form" onSubmit={submit}>
          {(view === "profile" || (signupFlow && step === 0)) && (
            <label>
              Tên hiển thị
              <input name="name" defaultValue={view === "profile" ? profile.name : ""} placeholder="Ví dụ: Nguyễn Văn A" maxLength={60} required autoComplete="name" />
            </label>
          )}
          {(view === "profile" || (signupFlow && step === 0) || (["reset-password", "change-email"].includes(view) && step === 0)) && (
            <label>
              Địa chỉ email
              <input
                type="email"
                name="email"
                value={signupFlow ? confirmEmail : undefined}
                defaultValue={!signupFlow ? (view === "profile" ? profile.email : "") : undefined}
                onChange={signupFlow ? (event) => setConfirmEmail(event.target.value) : undefined}
                placeholder="ban@example.com"
                required
                autoComplete="email"
                readOnly={connected && view === "profile"}
              />
            </label>
          )}
          {(view === "change-password" || (view === "change-email" && step === 0)) && (
            <label>
              Mật khẩu hiện tại
              <input type="password" name="current_password" required minLength={8} maxLength={128} autoComplete="current-password" />
            </label>
          )}
          {passwordFields && (
            <>
              <label>
                {signupFlow ? "Mật khẩu" : "Mật khẩu mới"}
                <input
                  type="password"
                  name="password"
                  placeholder="Tối thiểu 8 ký tự (chữ hoa, chữ thường, số, ký tự đặc biệt)"
                  minLength={8}
                  maxLength={128}
                  required
                  autoComplete="new-password"
                />
              </label>
              <label>
                Nhập lại mật khẩu
                <input type="password" name="confirmation" placeholder="Nhập lại mật khẩu phía trên" minLength={8} maxLength={128} required autoComplete="new-password" />
              </label>
            </>
          )}
          {signupFlow && step === 0 && (
            <button
              type="button"
              className="app-link-btn"
              disabled={pending}
              onClick={() => {
                const current = confirmEmail.trim();
                setEmail(current);
                setEditingEmail(!current);
                setCodeValue("");
                setStep(1);
                setNotice(`Nhập địa chỉ email đã đăng ký và mã xác nhận gồm ${codeLength} chữ số đã gửi tới hộp thư của bạn.`);
                setError("");
              }}
            >
              Đã nhận được mã xác nhận qua email? Bấm vào đây để nhập mã →
            </button>
          )}
          {codeFlow && step === 1 && (
            <>
              {signupFlow ? (
                editingEmail || !email ? (
                  <label>
                    Địa chỉ email nhận mã
                    <input
                      type="email"
                      value={confirmEmail}
                      onChange={(event) => {
                        setConfirmEmail(event.target.value);
                        setEmail(event.target.value.trim());
                      }}
                      placeholder="ban@example.com"
                      required
                      autoComplete="email"
                    />
                  </label>
                ) : (
                  <div className="app-email-badge">
                    <span>Email nhận mã: <strong>{email}</strong></span>
                    <button
                      type="button"
                      className="app-link-btn"
                      onClick={() => {
                        setConfirmEmail(email);
                        setEditingEmail(true);
                      }}
                    >
                      Đổi email
                    </button>
                  </div>
                )
              ) : (
                <p className="app-muted">Địa chỉ xác nhận: <strong>{email}</strong></p>
              )}
              <label>
                Mã xác nhận ({codeLength} chữ số gửi qua email)
                <input
                  name="code"
                  className="app-code-input"
                  value={codeValue}
                  onChange={(event) => setCodeValue(event.target.value.replace(/\D+/g, "").slice(0, 8))}
                  inputMode="numeric"
                  placeholder={"•".repeat(codeLength)}
                  minLength={6}
                  maxLength={8}
                  required
                  autoFocus
                  autoComplete="one-time-code"
                />
              </label>
              <div className="app-dialog-actions" style={{ marginTop: 4, justifyContent: "space-between" }}>
                {view !== "change-email" && (
                  <button type="button" className="app-btn" onClick={resend} disabled={pending}>
                    Gửi lại mã mới
                  </button>
                )}
                <button
                  type="button"
                  className="app-btn"
                  disabled={pending}
                  onClick={() => {
                    setStep(0);
                    setCodeValue("");
                    setNotice("");
                    setError("");
                  }}
                >
                  {signupFlow ? "← Quay lại bước 1" : "Nhập lại thông tin"}
                </button>
              </div>
            </>
          )}
          {view === "verify-email" && step === 0 && <p className="app-muted">Xác nhận địa chỉ {profile.email}.</p>}
          {view === "profile" && (
            <>
              <p className="app-notice">
                Vai trò: Người học.{" "}
                {connected && (cognito ? "Email được xác nhận khi đăng ký." : emailVerified ? "Email đã xác nhận trong môi trường hiện tại." : "Email chưa xác nhận.")}
              </p>
              {connected && !cognito && !emailVerified && (
                <button type="button" className="app-btn" onClick={() => onNavigate?.("verify-email")}>
                  Xác nhận email
                </button>
              )}
            </>
          )}
          {view === "settings" && (
            <>
              <label>
                Ngôn ngữ đang học
                <select name="learningLanguage" defaultValue={profile.learningLanguage}>
                  <option value="ja">Tiếng Nhật</option>
                  <option value="zh">Tiếng Trung</option>
                  {!connected && (
                    <>
                      <option value="en">Tiếng Anh</option>
                      <option value="fr">Tiếng Pháp</option>
                    </>
                  )}
                </select>
              </label>
              <label>
                Múi giờ
                <select name="timezone" defaultValue={profile.timezone}>
                  <option value="Asia/Ho_Chi_Minh">Việt Nam · UTC+7</option>
                  <option value="Asia/Tokyo">Nhật Bản · UTC+9</option>
                  <option value="UTC">UTC</option>
                </select>
              </label>
              {connected && (
                <div className="app-dialog-actions">
                  <button type="button" className="app-btn" onClick={() => onNavigate?.("change-password")}>
                    Đổi mật khẩu
                  </button>
                  {!cognito && (
                    <button type="button" className="app-btn" onClick={() => onNavigate?.("change-email")}>
                      Đổi email
                    </button>
                  )}
                  <button
                    type="button"
                    className="app-btn"
                    disabled={pending}
                    onClick={async () => {
                      if (!onAuthAction || pending) return;
                      setPending(true);
                      try {
                        await onAuthAction("logout-all");
                        onClose();
                      } catch (reason) {
                        setError(reason instanceof Error ? reason.message : "Chưa đăng xuất được.");
                      } finally {
                        setPending(false);
                      }
                    }}
                  >
                    Đăng xuất mọi phiên
                  </button>
                </div>
              )}
            </>
          )}
          {notice && <p className="app-notice" role="status">{notice}</p>}
          {error && <p className="app-inline-error" role="alert">{error}</p>}
          <div className="app-dialog-actions">
            <button type="button" className="app-btn" onClick={onClose} disabled={pending}>
              Hủy
            </button>
            <button type="submit" className="app-btn app-btn-primary" disabled={pending}>
              {submitLabel}
            </button>
          </div>
        </form>
      )}
    </AppDialog>
  );
}
