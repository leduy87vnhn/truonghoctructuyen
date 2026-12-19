import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookOpenCheck, CheckCircle2, Eye, EyeOff, KeyRound, Lock, Mail, MailCheck, Phone, School, ShieldCheck, User, Users, XCircle } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { api } from '../api.js';
import { LANGUAGES } from '../i18n/index.js';
import { Field, Spinner, useErrorText, useToast } from '../ui.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import IntroVideoButton from '../components/IntroVideo.jsx';

export function LangSwitch() {
  const { i18n } = useTranslation();
  const { setLocale } = useAuth();
  return (
    <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
      {LANGUAGES.map((l) => (
        <button key={l.code} className={`chip ${i18n.language === l.code ? 'active' : ''}`} onClick={() => setLocale(l.code)}>
          {l.flag} {l.label}
        </button>
      ))}
    </div>
  );
}

function AuthShell({ title, sub, children, footer }) {
  return (
    <div className="auth-page">
      <div className="auth-card stack">
        <div className="center stack-sm" style={{ alignItems: 'center' }}>
          <img className="brand-logo" src="/icon-192.png" alt="Lớp Học Trực Tuyến" width="96" height="96" style={{ width: 96, height: 96 }} />
          <h1 className="mt-2">{title}</h1>
          {sub && <p className="muted">{sub}</p>}
        </div>
        <div className="card stack" style={{ padding: 22 }}>{children}</div>
        {footer && <div className="center small">{footer}</div>}
        <IntroVideoButton variant="card" label="Xem video giới thiệu website" sub="2 phút để biết Teacher Assistant giúp gì cho thầy cô và phụ huynh" />
        <LangSwitch />
      </div>
      <SiteFooter floating />
    </div>
  );
}

const PwInput = (props) => {
  const [visible, setVisible] = useState(false);
  return <div className="input-icon">
    <Lock size={18} />
    <input className="input password-input" type={visible ? 'text' : 'password'} autoComplete="new-password" minLength={12} required {...props} />
    <button type="button" className="password-toggle" onClick={() => setVisible((value) => !value)} aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} title={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>
      {visible ? <EyeOff size={18} /> : <Eye size={18} />}
    </button>
  </div>;
};

export function Login() {
  const { t } = useTranslation();
  const { login, verifyMfa } = useAuth();
  const errText = useErrorText();
  const toast = useToast();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ email: '', password: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mfa, setMfa] = useState(null);
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const result = await login(form.email, form.password);
      if (result?.mfa_required) {
        setMfa(result);
        return;
      }
      nav(params.get('next') || '/', { replace: true });
    } catch (e2) {
      setErr(e2);
    } finally {
      setBusy(false);
    }
  };
  const submitMfa = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await verifyMfa(mfa.challenge_id, code);
      nav(params.get('next') || '/', { replace: true });
    } catch (e2) {
      setErr(e2);
    } finally {
      setBusy(false);
    }
  };
  const resend = async () => {
    await api.post('/auth/resend-verification', { email: form.email }).catch(() => {});
    toast.success(t('auth.verificationResent'));
  };

  return (
    <AuthShell
      title={t('auth.welcome')}
      sub={t('auth.loginSub')}
      footer={<>{t('auth.noAccount')} <Link to="/register" className="bold">{t('auth.register')}</Link></>}
    >
      {mfa ? <form className="stack" onSubmit={submitMfa}>
        <div className="center"><ShieldCheck size={36} color="var(--primary)" /></div>
        <p className="small muted center">Nhập mã xác thực 6 số đã gửi tới {mfa.destination}.</p>
        <Field label="Mã xác thực">
          <input className="input center" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        </Field>
        {err && <div className="form-error">{errText(err)}</div>}
        <button className="btn btn-gradient btn-lg btn-block" disabled={busy || code.length !== 6}>{busy ? <Spinner small /> : 'Xác thực'}</button>
        <button type="button" className="btn btn-ghost" onClick={() => { setMfa(null); setCode(''); setErr(null); }}>Quay lại</button>
      </form> : <form className="stack" onSubmit={submit}>
        <Field label="Email hoặc số điện thoại">
          <div className="input-icon">
            <Mail size={18} />
            <input className="input" type="text" autoComplete="username" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
        </Field>
        <Field label={t('auth.password')}>
          <div className="input-icon">
            <Lock size={18} />
            <input className="input password-input" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </Field>
        <div className="right"><Link to="/forgot-password" className="small bold">{t('auth.forgot')}</Link></div>
        {err && (
          <div className="form-error stack-sm">
            <span>{errText(err)}</span>
            {err.code === 'EMAIL_NOT_VERIFIED' && (
              <button type="button" className="btn btn-sm" onClick={resend}>{t('auth.resendVerification')}</button>
            )}
          </div>
        )}
        <button className="btn btn-gradient btn-lg btn-block" disabled={busy}>{busy ? <Spinner small /> : t('auth.login')}</button>
      </form>}
    </AuthShell>
  );
}

function CheckEmail({ email, title, desc }) {
  const { t } = useTranslation();
  const toast = useToast();
  return (
    <div className="center stack" style={{ alignItems: 'center' }}>
      <div className="empty-ic tone-green" style={{ margin: 0 }}><MailCheck size={32} /></div>
      <h2>{title || t('auth.checkEmail')}</h2>
      <p className="muted">{desc || t('auth.checkEmailDesc', { email })}</p>
      {email && (
        <button
          className="btn btn-soft"
          onClick={async () => {
            await api.post('/auth/resend-verification', { email }).catch(() => {});
            toast.success(t('auth.verificationResent'));
          }}
        >
          {t('auth.resendVerification')}
        </button>
      )}
      <Link to="/login" className="bold small">{t('auth.backToLogin')}</Link>
    </div>
  );
}

export function Register() {
  const { t } = useTranslation();
  const { register } = useAuth();
  const errText = useErrorText();
  const nav = useNavigate();
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', password: '', accountType: 'teacher', acceptTerms: false, termsVersion: '2026-12-13' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await register(form);
      if (r.pending) setPending(r.email);
      else nav('/', { replace: true });
    } catch (e2) {
      setErr(e2);
    } finally {
      setBusy(false);
    }
  };

  if (pending) {
    return (
      <AuthShell title={t('auth.registerTitle')}>
        <CheckEmail email={pending} />
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={t('auth.registerTitle')}
      sub={t('auth.registerSub')}
      footer={<>{t('auth.haveAccount')} <Link to="/login" className="bold">{t('auth.login')}</Link></>}
    >
      <form className="stack" onSubmit={submit}>
        <div className="seg">
          <button type="button" className={form.accountType === 'teacher' ? 'active' : ''} onClick={() => setForm({ ...form, accountType: 'teacher' })}>
            <School size={17} /> {t('auth.iAmTeacher')}
          </button>
          <button type="button" className={form.accountType === 'student' ? 'active' : ''} onClick={() => setForm({ ...form, accountType: 'student' })}>
            <BookOpenCheck size={17} /> {t('auth.iAmStudent')}
          </button>
          <button type="button" className={form.accountType === 'parent' ? 'active' : ''} onClick={() => setForm({ ...form, accountType: 'parent' })}>
            <Users size={17} /> {t('auth.iAmParent')}
          </button>
        </div>
        <Field label={t('auth.fullName')}>
          <div className="input-icon">
            <User size={18} />
            <input className="input" required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          </div>
        </Field>
        <Field label={t('auth.email')}>
          <div className="input-icon">
            <Mail size={18} />
            <input className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
        </Field>
        <Field label="Số điện thoại" hint="Không bắt buộc">
          <div className="input-icon">
            <Phone size={18} />
            <input className="input" type="tel" autoComplete="tel" placeholder="0901234567 (không bắt buộc)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
        </Field>
        <Field label={t('auth.password')} hint={t('auth.passwordHint')}>
          <PwInput value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <details className="card-flat" style={{ padding: 12 }}>
          <summary className="bold clickable">Điều khoản sử dụng và Quy tắc cộng đồng</summary>
          <div className="small stack-sm" style={{ marginTop: 12, maxHeight: 260, overflow: 'auto', paddingRight: 6 }}>
            <p><b>1. Quyền sử dụng nội dung:</b> Khi tạo hoặc đăng tải đề thi, câu hỏi và học liệu, bạn xác nhận mình có quyền sử dụng nội dung đó. Bạn đồng ý cho Lớp Học Trực Tuyến quyền lưu trữ, sao chép, biên tập định dạng, phân phối, chia sẻ, cấp phép và khai thác nội dung này cho cá nhân hoặc tổ chức khác, kể cả cho mục đích thương mại, phù hợp pháp luật và chính sách bảo vệ dữ liệu.</p>
            <p><b>2. Chuẩn mực nội dung:</b> Không đăng tải hoặc trao đổi nội dung tuyên truyền, vận động hay tranh luận chính trị; nội dung dung tục, khiêu dâm, bạo lực, thù ghét, phân biệt đối xử hoặc trái thuần phong mỹ tục Việt Nam; không xúc phạm, đe dọa, quấy rối, tấn công hoặc bắt nạt người khác.</p>
            <p><b>3. An toàn hệ thống:</b> Không sử dụng website để gây hại cho bất kỳ cá nhân hoặc tổ chức nào; không lừa đảo, mạo danh, phát tán mã độc, thư rác, nội dung bất hợp pháp; không dò quét, xâm nhập, phá hoại, làm gián đoạn hoặc vượt qua biện pháp bảo vệ và hạn mức của hệ thống.</p>
            <p><b>4. Quyền riêng tư:</b> Không thu thập, sao chép, công bố, mua bán hoặc sử dụng thông tin cá nhân, dữ liệu học sinh hay thông tin của tổ chức lấy từ website cho mục đích khác với hoạt động giáo dục và phạm vi được chủ thể có thẩm quyền cho phép.</p>
            <p><b>5. Trách nhiệm tài khoản:</b> Bạn chịu trách nhiệm bảo mật tài khoản, tính chính xác của nội dung và việc tuân thủ quyền sở hữu trí tuệ, quyền trẻ em và pháp luật. Không chia sẻ mật khẩu, khóa truy cập hoặc cho người khác sử dụng tài khoản trái phép.</p>
            <p><b>6. Xử lý vi phạm:</b> Hệ thống có quyền ẩn hoặc gỡ nội dung, giới hạn tính năng, tạm khóa hoặc chấm dứt tài khoản và phối hợp với cơ quan có thẩm quyền khi cần thiết. Điều khoản có thể được cập nhật; phiên bản mới sẽ được thông báo hoặc yêu cầu chấp thuận lại khi phù hợp.</p>
          </div>
        </details>
        <label className="check" style={{ alignItems: 'flex-start' }}>
          <input type="checkbox" required checked={form.acceptTerms} onChange={(e) => setForm({ ...form, acceptTerms: e.target.checked })} />
          <span>Tôi đã đọc, hiểu và đồng ý với toàn bộ Điều khoản sử dụng và Quy tắc cộng đồng nêu trên.</span>
        </label>
        {err && <div className="form-error">{errText(err)}</div>}
        <button className="btn btn-gradient btn-lg btn-block" disabled={busy || !form.acceptTerms}>{busy ? <Spinner small /> : t('auth.createAccount')}</button>
      </form>
    </AuthShell>
  );
}

export function ForgotPassword() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    await api.post('/auth/forgot-password', { email }).catch(() => {});
    setBusy(false);
    setSent(true);
  };
  return (
    <AuthShell title={t('auth.forgotTitle')} sub={!sent && t('auth.forgotSub')}>
      {sent ? (
        <CheckEmail title={t('auth.checkEmail')} desc={t('auth.resetSentDesc', { email })} />
      ) : (
        <form className="stack" onSubmit={submit}>
          <Field label={t('auth.email')}>
            <div className="input-icon">
              <Mail size={18} />
              <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </Field>
          <button className="btn btn-gradient btn-lg btn-block" disabled={busy}>{busy ? <Spinner small /> : t('auth.sendResetLink')}</button>
          <Link to="/login" className="center bold small">{t('auth.backToLogin')}</Link>
        </form>
      )}
    </AuthShell>
  );
}

function ResultState({ ok, title, desc, action }) {
  return (
    <div className="center stack" style={{ alignItems: 'center' }}>
      <div className={`empty-ic ${ok ? 'tone-green' : 'tone-red'}`} style={{ margin: 0 }}>
        {ok ? <CheckCircle2 size={32} /> : <XCircle size={32} />}
      </div>
      <h2>{title}</h2>
      {desc && <p className="muted">{desc}</p>}
      {action}
    </div>
  );
}

/** Đặt lại mật khẩu (quên mật khẩu) hoặc đặt mật khẩu lần đầu (tài khoản do admin tạo). */
export function ResetPassword() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const { loginWithToken } = useAuth();
  const errText = useErrorText();
  const nav = useNavigate();
  const [pw, setPw] = useState({ a: '', b: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const token = params.get('token');

  const submit = async (e) => {
    e.preventDefault();
    if (pw.a !== pw.b) return setErr({ code: 'PASSWORD_MISMATCH' });
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post('/auth/reset-password', { token, password: pw.a });
      await loginWithToken(r.token);
      nav('/', { replace: true });
    } catch (e2) {
      setErr(e2);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthShell title={t('auth.resetTitle')} sub={t('auth.resetSub')}>
      <form className="stack" onSubmit={submit}>
        <Field label={t('auth.newPassword')} hint={t('auth.passwordHint')}>
          <PwInput value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} />
        </Field>
        <Field label={t('auth.confirmPassword')}>
          <PwInput value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} />
        </Field>
        {err && <div className="form-error">{errText(err)}</div>}
        {err?.code === 'TOKEN_INVALID' && <Link to="/forgot-password" className="center bold small">{t('auth.requestNewLink')}</Link>}
        <button className="btn btn-gradient btn-lg btn-block" disabled={busy || !token}>{busy ? <Spinner small /> : t('auth.savePassword')}</button>
      </form>
    </AuthShell>
  );
}

/** Tự gọi API xác nhận token một lần khi mở trang (dùng cho link trong email). */
function useTokenAction(path) {
  const [params] = useSearchParams();
  const { loginWithToken } = useAuth();
  const [state, setState] = useState({ loading: true, error: null });
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    api
      .post(path, { token: params.get('token') || '' })
      .then(async (r) => {
        if (r.token) await loginWithToken(r.token);
        setState({ loading: false, error: null });
      })
      .catch((error) => setState({ loading: false, error }));
  }, [path, params, loginWithToken]);
  return state;
}

export function VerifyEmail() {
  const { t } = useTranslation();
  const errText = useErrorText();
  const { loading, error } = useTokenAction('/auth/verify-email');
  return (
    <AuthShell title={t('auth.verifyTitle')}>
      {loading ? (
        <Spinner />
      ) : error ? (
        <ResultState ok={false} title={t('auth.verifyFailed')} desc={errText(error)} action={<Link to="/login" className="btn btn-soft">{t('auth.backToLogin')}</Link>} />
      ) : (
        <ResultState ok title={t('auth.verifySuccess')} desc={t('auth.verifySuccessDesc')} action={<Link to="/" className="btn btn-gradient">{t('auth.start')}</Link>} />
      )}
    </AuthShell>
  );
}

export function ConfirmPasswordChange() {
  const { t } = useTranslation();
  const errText = useErrorText();
  const { loading, error } = useTokenAction('/auth/confirm-password-change');
  return (
    <AuthShell title={t('auth.confirmChangeTitle')}>
      {loading ? (
        <Spinner />
      ) : error ? (
        <ResultState ok={false} title={t('auth.confirmChangeFailed')} desc={errText(error)} action={<Link to="/settings" className="btn btn-soft">{t('nav.settings')}</Link>} />
      ) : (
        <ResultState ok title={t('auth.passwordChanged')} desc={t('auth.passwordChangedDesc')} action={<Link to="/" className="btn btn-gradient">{t('auth.start')}</Link>} />
      )}
    </AuthShell>
  );
}

/** Bắt buộc đổi mật khẩu (vd. tài khoản admin mặc định lần đầu đăng nhập). */
export function ForceChangePassword() {
  const { t } = useTranslation();
  const { loginWithToken, logout, user } = useAuth();
  const errText = useErrorText();
  const [f, setF] = useState({ current: '', a: '', b: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (f.a !== f.b) return setErr({ code: 'PASSWORD_MISMATCH' });
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post('/auth/change-password', { currentPassword: f.current, newPassword: f.a });
      if (r.token) await loginWithToken(r.token);
    } catch (e2) {
      setErr(e2);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthShell title={t('auth.forceChangeTitle')} sub={t('auth.forceChangeSub', { email: user.email })} footer={<button className="btn btn-ghost" onClick={logout}>{t('auth.logout')}</button>}>
      <form className="stack" onSubmit={submit}>
        <Field label={t('auth.currentPassword')}>
          <PwInput autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
        </Field>
        <Field label={t('auth.newPassword')} hint={t('auth.passwordHint')}>
          <PwInput value={f.a} onChange={(e) => setF({ ...f, a: e.target.value })} />
        </Field>
        <Field label={t('auth.confirmPassword')}>
          <PwInput value={f.b} onChange={(e) => setF({ ...f, b: e.target.value })} />
        </Field>
        {err && <div className="form-error">{errText(err)}</div>}
        <button className="btn btn-gradient btn-lg btn-block" disabled={busy}>{busy ? <Spinner small /> : t('auth.savePassword')}</button>
      </form>
    </AuthShell>
  );
}
