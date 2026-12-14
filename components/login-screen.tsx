"use client";

import { useState } from "react";
import { useTheme } from "next-themes";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail, Moon, ShieldCheck, Sun, UsersRound } from "lucide-react";
import { BrandMark } from "./brand-mark";

const loginSchema = z.object({
  email: z.email("Email công ty chưa hợp lệ."),
  password: z.string().min(1, "Nhập mật khẩu."),
});
const mockLoginSchema = loginSchema.extend({ password: z.string().min(8, "Mật khẩu cần ít nhất 8 ký tự.") });

type LoginValues = z.infer<typeof loginSchema>;

export function LoginScreen({ onSignIn, onAuthenticate, sessionExpired }: { onSignIn: () => void; onAuthenticate?: (email: string, password: string) => Promise<void>; sessionExpired?: boolean }) {
  const { resolvedTheme, setTheme } = useTheme();
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [otp, setOtp] = useState("123456");
  const { control, handleSubmit, formState: { errors } } = useForm<LoginValues>({ resolver: zodResolver(onAuthenticate ? loginSchema : mockLoginSchema), defaultValues: { email: onAuthenticate ? "" : "ha.nguyen@ohriise.vn", password: onAuthenticate ? "" : "demo1234" } });

  async function submit(values: LoginValues) {
    if (onAuthenticate) { setLoading(true); setNotice(""); try { await onAuthenticate(values.email, values.password); } catch (cause) { setNotice((cause as Error).message); } finally { setLoading(false); } return; }
    setLoading(true);
    window.setTimeout(() => {
      setLoading(false);
      setMfaRequired(true);
    }, 450);
  }

  return (
    <main className="login-shell">
      <section className="login-story" aria-label="oHRiise">
        <div className="login-story-copy">
          <span className="login-brand-icon"><BrandMark compact /></span>
          <p>oHRiise</p>
          <strong>Quản trị nhân sự<br />cho đội ngũ</strong>
        </div>
        <div className="login-art" aria-hidden="true"><span /><span /><span /><div><UsersRound size={46} strokeWidth={1.25} /></div></div>
      </section>

      <section className="login-panel">
        <button className="login-theme-toggle" type="button" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")} aria-label="Chuyển đổi giao diện sáng tối" title="Chuyển đổi giao diện sáng tối">
          <Sun className="theme-sun" size={16} strokeWidth={1.6} />
          <span>Giao diện</span>
          <Moon className="theme-moon" size={16} strokeWidth={1.6} />
        </button>
        <div className="login-card">
          <div className="mobile-brand"><BrandMark /></div>
          <h1>{mfaRequired ? "Xác nhận đăng nhập" : "Đăng nhập"}</h1>
          <p className="login-subtitle">{mfaRequired ? "Nhập mã 6 số từ ứng dụng xác thực. Mã demo đã được điền sẵn." : "Tiếp tục với tài khoản doanh nghiệp của bạn."}</p>

          {!mfaRequired ? <form onSubmit={handleSubmit(submit)} className="login-form" noValidate>
            <label>
              <span>Email công ty</span>
              <div className="input-wrap">
                <Mail size={16} strokeWidth={1.5} />
                <Controller name="email" control={control} render={({ field }) => <input type="email" {...field} value={field.value ?? ""} autoComplete="username" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "login-email-error" : undefined} aria-label="Email công ty" />} />
              </div>
              {errors.email && <small className="field-error" id="login-email-error">{errors.email.message}</small>}
            </label>
            <label>
              <span>Mật khẩu</span>
              <div className="input-wrap">
                <LockKeyhole size={16} strokeWidth={1.5} />
                <Controller name="password" control={control} render={({ field }) => <input type={showPassword ? "text" : "password"} {...field} value={field.value ?? ""} autoComplete="current-password" aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? "login-password-error" : undefined} aria-label="Mật khẩu" />} />
                <button type="button" className="input-action" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}>
                  {showPassword ? <EyeOff size={16} strokeWidth={1.5} /> : <Eye size={16} strokeWidth={1.5} />}
                </button>
              </div>
              {errors.password && <small className="field-error" id="login-password-error">{errors.password.message}</small>}
            </label>
            <button type="button" className="forgot-link" onClick={() => setNotice("Liên hệ quản trị viên để cấp lại thông tin đăng nhập demo.")}>Quên mật khẩu?</button>
            <button className="primary-button login-button" type="submit" disabled={loading}>
              {loading ? "Đang xác thực..." : "Đăng nhập"}
              {!loading && <ArrowRight size={17} strokeWidth={1.5} />}
            </button>
          </form> : <form className="login-form" onSubmit={(event) => { event.preventDefault(); if (!/^\d{6}$/.test(otp)) { setNotice("Mã xác thực phải gồm đúng 6 chữ số."); return; } setLoading(true); window.setTimeout(onSignIn, 350); }}><label><span>Mã xác thực</span><div className="input-wrap otp-input"><ShieldCheck size={16} strokeWidth={1.5} /><input inputMode="numeric" maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ""))} aria-label="Mã xác thực 6 số" /></div></label><button className="primary-button login-button" type="submit" disabled={loading}>{loading ? "Đang xác nhận..." : "Xác nhận và tiếp tục"}<ArrowRight size={17} strokeWidth={1.5} /></button><button className="forgot-link" type="button" onClick={() => setMfaRequired(false)}>Quay lại đăng nhập</button></form>}

          {!mfaRequired && !onAuthenticate && <><div className="login-alternative"><span>hoặc</span></div>
          <button className="google-button" type="button" onClick={onSignIn}>
            <span className="google-g">G</span> Tiếp tục với Google Workspace
          </button></>}
          {(notice || sessionExpired) && <p className="login-notice" role="status">{notice || "Phiên đăng nhập đã hết. Vui lòng đăng nhập lại."}</p>}
        </div>
      </section>
    </main>
  );
}
