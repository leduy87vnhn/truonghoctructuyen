import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle, Bell, BookMarked, BookOpen, BookOpenCheck, Building2, CalendarDays, ChartColumn, Check, ChevronDown, Clapperboard, ClipboardCheck, ClipboardList, Grid2x2, Home, Library, LogOut, MessageCircle, Plus, Settings as SettingsIcon, ShieldCheck,
  Sparkles, Star, User, Users, UsersRound,
} from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { api } from '../api.js';
import { Avatar, colorFor, initials } from '../ui.jsx';
import WebAssistantWidget from '../pages/WebAssistant.jsx';
import { PlanBadge, PlanRemaining, expiringSoon } from '../components/PlanBadge.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import { screenKeyForPath } from '../screenVisibility.js';

function Brand() {
  return (
    <div className="brand">
      <img className="brand-logo" src="/logo-sm.png" alt="" width="40" height="40" />
      <span className="brand-name">Lớp Học<span style={{ color: 'var(--primary)' }}> Trực Tuyến</span></span>
    </div>
  );
}

export function wsLabel(ws, t) {
  if (!ws) return '';
  return ws.type === 'personal' ? t('workspace.personal') : ws.name;
}

function WorkspaceSwitcher() {
  const { t } = useTranslation();
  const { workspaces, workspace, switchWorkspace, screenEnabled } = useAuth();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  if (!workspace) return null;
  const staff = workspaces.filter((w) => !['student', 'parent'].includes(w.role_key));
  const dot = (w) => (
    <div className="ws-dot" style={{ background: w.type === 'personal' ? 'var(--gradient)' : colorFor(w.name) }}>
      {w.type === 'personal' ? <User size={15} /> : initials(w.name)}
    </div>
  );
  return (
    <div className="dropdown grow" ref={ref} style={{ minWidth: 0 }}>
      <button className="ws-switch" onClick={() => setOpen(!open)}>
        {dot(workspace)}
        <div className="truncate" style={{ textAlign: 'left' }}>
          <div className="bold small truncate">{wsLabel(workspace, t)}</div>
          <div className="xs muted truncate">{t(`roles.${workspace.role_key}`, { defaultValue: workspace.role_name })}</div>
        </div>
        <ChevronDown size={16} className="muted" />
      </button>
      {open && (
        <div className="menu ws-menu">
          <div className="side-label" style={{ paddingTop: 4 }}>{t('workspace.switch')}</div>
          {staff.map((w) => (
            <button
              key={w.id}
              className={`ws-item ${w.id === workspace.id ? 'active' : ''}`}
              onClick={() => {
                switchWorkspace(w.id);
                setOpen(false);
                nav('/');
              }}
            >
              {dot(w)}
              <div className="grow">
                <div className="bold small">{wsLabel(w, t)}</div>
                <div className="xs muted">
                  {w.type === 'personal' ? t('workspace.personalDesc') : t(`workspace.kind.${w.org_kind}`)} · {t(`roles.${w.role_key}`, { defaultValue: w.role_name })}
                </div>
              </div>
              {w.id === workspace.id && <Check size={18} color="var(--primary)" />}
            </button>
          ))}
          {screenEnabled('workspaces') && <><div className="divider" style={{ margin: '6px 0' }} />
          <button className="ws-item" onClick={() => { setOpen(false); nav('/workspaces'); }}>
            <div className="ws-dot tone-primary"><Plus size={16} /></div>
            <span className="small bold">{t('workspace.manage')}</span>
          </button></>}
        </div>
      )}
    </div>
  );
}

function useUnread() {
  const [n, setN] = useState(0);
  const loc = useLocation();
  useEffect(() => {
    let alive = true;
    const load = () => api.get('/notifications').then((r) => alive && setN(r.unread)).catch(() => {});
    load();
    const id = setInterval(load, 60000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [loc.pathname]);
  return n;
}

function UserMenu() {
  const { t } = useTranslation();
  const { user, plan, logout, screenEnabled } = useAuth();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return (
    <div className="dropdown" ref={ref}>
      <button className="btn btn-ghost btn-icon" onClick={() => setOpen(!open)} aria-label="account">
        <Avatar name={user.full_name} src={user.avatar_url} size="sm" />
      </button>
      {open && (
        <div className="menu">
          <div style={{ padding: '8px 12px' }}>
            <div className="bold small">{user.full_name}</div>
            <div className="xs muted">{user.email}</div>
            <button type="button" className="row" style={{ gap: 6, marginTop: 8, padding: 0, background: 'none', border: 0, cursor: 'pointer', flexWrap: 'wrap', textAlign: 'left' }} onClick={() => { setOpen(false); nav('/subscription'); }} title="Gói tài khoản">
              <PlanBadge plan={plan} size="xs" /> <PlanRemaining plan={plan} />
            </button>
          </div>
          <div className="divider" style={{ margin: '4px 0' }} />
          {screenEnabled('settings') && <button onClick={() => { setOpen(false); nav('/settings'); }}><SettingsIcon size={17} /> {t('nav.settings')}</button>}
          <button onClick={logout}><LogOut size={17} /> {t('auth.logout')}</button>
        </div>
      )}
    </div>
  );
}

/** Mục "Gói tài khoản" ở thanh bên: kèm hạng gói và số ngày còn lại. */
function PlanLink() {
  const { plan, screenEnabled } = useAuth();
  if (!screenEnabled('subscription')) return null;
  return (
    <NavLink to="/subscription" className={({ isActive }) => `side-link ${isActive ? 'active' : ''}`} title={plan?.ends_at ? undefined : 'Gói Standard không giới hạn thời gian'}>
      <Star size={19} />
      <span className="grow" style={{ minWidth: 0 }}>
        <span className="row" style={{ gap: 6 }}>Gói tài khoản <PlanBadge plan={plan} size="xs" /></span>
        {plan && plan.code !== 'FREE' && <PlanRemaining plan={plan} className={`xs ${expiringSoon(plan) ? '' : 'muted'}`} />}
      </span>
    </NavLink>
  );
}

function TeacherSidebar() {
  const { t } = useTranslation();
  const { can, workspace, isAdmin, screenEnabled } = useAuth();
  const showOrg = workspace?.type === 'organization' && (can('member.manage') || can('report.view_org') || can('class.manage_all'));
  const L = ({ to, icon: Icon, label, end }) => !screenEnabled(screenKeyForPath(to)) ? null : (
    <NavLink to={to} end={end} className={({ isActive }) => `side-link ${isActive ? 'active' : ''}`}>
      <Icon size={19} /> {label}
    </NavLink>
  );
  const Sub = ({ to, label }) => !screenEnabled(screenKeyForPath(to)) ? null : (
    <NavLink to={to} className={({ isActive }) => (isActive ? 'active' : '')}>{label}</NavLink>
  );
  return (
    <aside className="sidebar">
      <div style={{ padding: '0 8px 14px' }}><Brand /></div>
      {workspace && (
        <>
          <L to="/" end icon={Home} label={t('nav.dashboard')} />
          <div className="side-group">
            <L to="/classes" icon={Users} label={t('nav.classes')} />
            <div className="side-sub">
              <Sub to="/classes" label={t('nav.classList')} />
              <Sub to="/students" label={t('nav.students')} />
            </div>
          </div>
          <L to="/schools" icon={Building2} label="Trường học" />
          {(can('student.manage') || can('member.manage')) && <L to="/identity" icon={UsersRound} label="Danh tính" />}
          <div className="side-group">
            <L to="/teaching" icon={BookOpen} label={t('nav.teaching')} />
            <div className="side-sub">
              <Sub to="/teaching" label="Học liệu" />
              <Sub to="/cartoons" label="Bài Giảng Qua Phim" />
            </div>
          </div>
          <L to="/calendar" icon={CalendarDays} label="Lịch dạy" />
          <div className="side-group">
            <L to="/exams" icon={ClipboardList} label={t('nav.exercises')} />
            <div className="side-sub">
              <Sub to="/questions" label={t('nav.questionBank')} />
              <Sub to="/exams/ai" label="Ra đề" />
              <Sub to="/exams" label={t('nav.examBank')} />
              <Sub to="/assignments" label={t('nav.assigned')} />
              <Sub to="/grading" label={t('nav.toGrade')} />
              <Sub to="/self-study" label="Tự Ôn Tập" />
              <Sub to="/knowledge-summary" label="Tổng Hợp Kiến Thức" />
            </div>
          </div>
          <L to="/reports" icon={ChartColumn} label={t('nav.reports')} />
          <L to="/notifications" icon={Bell} label={t('nav.interaction')} />
          <L to="/chat" icon={MessageCircle} label="Cộng đồng" />
          <L to="/ai" icon={Sparkles} label={t('nav.ai')} />
          {showOrg && <L to="/org" icon={Building2} label={t('nav.org')} />}
        </>
      )}
      {isAdmin && (
        <>
          <div className="side-label">{t('nav.systemAdmin')}</div>
          <L to="/admin/users" icon={UsersRound} label={t('nav.users')} />
          <L to="/admin/system" icon={ShieldCheck} label={t('nav.system')} />
          <L to="/admin/exams" icon={ClipboardList} label="Kho đề hệ thống" />
          <L to="/admin/exam-errors" icon={AlertTriangle} label="Lỗi tạo đề" />
          <L to="/admin/cartoons" icon={Clapperboard} label="Bài Giảng Qua Phim" />
        </>
      )}
      <div style={{ marginTop: 'auto' }}>
        {!workspace && <L to="/self-study" icon={BookOpenCheck} label="Tự Ôn Tập" />}
        {!workspace && <L to="/knowledge-summary" icon={BookMarked} label="Tổng Hợp Kiến Thức" />}
        {!workspace && <L to="/cartoons" icon={Clapperboard} label="Bài Giảng Qua Phim" />}
        <L to="/workspaces" icon={Library} label={t('nav.workspaces')} />
        <PlanLink />
        <L to="/settings" icon={SettingsIcon} label={t('nav.settings')} />
      </div>
    </aside>
  );
}

function StudentSidebar() {
  const { t } = useTranslation();
  const { isParent, workspace, can, screenEnabled } = useAuth();
  const L = ({ to, icon: Icon, label, end }) => !screenEnabled(screenKeyForPath(to)) ? null : (
    <NavLink to={to} end={end} className={({ isActive }) => `side-link ${isActive ? 'active' : ''}`}>
      <Icon size={19} /> {label}
    </NavLink>
  );
  return (
    <aside className="sidebar">
      <div style={{ padding: '0 8px 14px' }}><Brand /></div>
      <div className="side-label">{isParent ? t('parent.nav.portal') : t('student.nav.portal')}</div>
      <L to="/s" end icon={ClipboardList} label={isParent ? t('parent.nav.children') : t('student.nav.assignments')} />
      <L to="/s/classes" icon={Users} label={t('student.nav.classes')} />
      <L to="/s/grades" icon={Star} label={t('student.nav.grades')} />
      <L to="/self-study" icon={BookOpenCheck} label="Tự Ôn Tập" />
      <L to="/knowledge-summary" icon={BookMarked} label="Tổng Hợp Kiến Thức" />
      <L to="/cartoons" icon={Clapperboard} label="Bài Giảng Qua Phim" />
      <L to="/ai" icon={Sparkles} label={t('nav.ai')} />
      <L to="/chat" icon={MessageCircle} label="Cộng đồng" />
      {isParent && workspace && can('exam.manage') && (
        <>
          {/* Phụ huynh tự soạn đề cho con ôn tập — không có giao bài / chấm bài */}
          <div className="side-label">Soạn đề cho con</div>
          <L to="/exams" icon={ClipboardList} label={t('nav.examBank')} />
          <L to="/questions" icon={Library} label={t('nav.questionBank')} />
        </>
      )}
      <L to="/notifications" icon={Bell} label={t('nav.notifications')} />
      <div style={{ marginTop: 'auto' }}>
        <PlanLink />
        <L to="/settings" icon={SettingsIcon} label={t('nav.settings')} />
      </div>
    </aside>
  );
}

function BottomNav({ items }) {
  return (
    <nav className="bottom-nav" style={{ '--bottom-nav-count': items.length }}>
      {items.map((i) => (
        <NavLink key={i.to} to={i.to} end={i.end} title={i.title || i.label} aria-label={i.title || i.label} className={({ isActive }) => (isActive || i.match?.() ? 'active' : '')}>
          <span className="nav-ic"><i.icon size={21} /></span>
          <span className="nav-label">{i.label}</span>
          {i.badge ? <span className="nav-badge">{i.badge > 99 ? '99+' : i.badge}</span> : null}
        </NavLink>
      ))}
    </nav>
  );
}

export default function AppLayout({ student }) {
  const { t } = useTranslation();
  const { workspace, isAdmin, isParent, screenEnabled } = useAuth();
  const unread = useUnread();
  const nav = useNavigate();
  const loc = useLocation();
  const mainRef = useRef(null);
  const [scrolled, setScrolled] = useState(false);
  // Mobile (.main tự cuộn) theo dõi scrollTop của .main; desktop cuộn trên cửa sổ như trước.
  useEffect(() => {
    const onMain = () => setScrolled((mainRef.current?.scrollTop || 0) > 4);
    const onWindow = () => setScrolled(window.scrollY > 4);
    mainRef.current?.addEventListener('scroll', onMain, { passive: true });
    window.addEventListener('scroll', onWindow, { passive: true });
    return () => {
      mainRef.current?.removeEventListener('scroll', onMain);
      window.removeEventListener('scroll', onWindow);
    };
  }, []);
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
    window.scrollTo(0, 0);
  }, [loc.pathname]);

  const starts = (...p) => () => p.some((x) => loc.pathname.startsWith(x));
  const teacherItems = workspace
    ? [
        { to: '/', end: true, icon: Home, label: t('nav.home') },
        { to: '/classes', icon: Users, label: t('nav.classes'), match: starts('/classes', '/students') },
        { to: '/assignments', icon: ClipboardList, label: t('nav.exercisesShort'), match: starts('/exams', '/questions', '/assignments', '/self-study') },
        { to: '/grading', icon: ClipboardCheck, label: t('nav.grading') },
        { to: '/chat', icon: MessageCircle, label: 'Cộng đồng' },
        { to: '/more', icon: Grid2x2, label: t('nav.more'), match: starts('/more', '/reports', '/ai', '/org', '/teaching', '/settings', '/workspaces', '/admin', '/knowledge-summary', '/cartoons') },
      ]
    : [
        ...(isAdmin ? [{ to: '/admin/users', icon: UsersRound, label: t('nav.users') }, { to: '/admin/system', icon: ShieldCheck, label: t('nav.system') }, { to: '/admin/exams', icon: ClipboardList, label: 'Kho đề hệ thống' }, { to: '/admin/exam-errors', icon: AlertTriangle, label: 'Lỗi tạo đề' }] : []),
        { to: '/cartoons', icon: Clapperboard, label: 'Bài Giảng Qua Phim' },
        { to: '/workspaces', icon: Library, label: t('nav.workspaces') },
        { to: '/settings', icon: SettingsIcon, label: t('nav.settings') },
      ];
  const studentItems = [
    { to: '/s', end: true, icon: ClipboardList, label: isParent ? t('parent.nav.children') : t('student.nav.assignments'), match: starts('/s/assignments','/self-study','/knowledge-summary','/cartoons') },
    { to: '/s/classes', icon: Users, label: t('student.nav.classes') },
    { to: '/s/grades', icon: Star, label: t('student.nav.grades') },
    ...(isParent && workspace?.permissions?.includes('exam.manage') ? [{ to: '/exams', icon: Library, label: 'Kho đề', match: starts('/exams', '/questions') }] : []),
    { to: '/ai', icon: Sparkles, label: 'Hướng dẫn', title: t('nav.ai') },
    { to: '/chat', icon: MessageCircle, label: 'Cộng đồng' },
  ];
  const visibleTeacherItems = teacherItems.filter((item) => item.to === '/more' || screenEnabled(screenKeyForPath(item.to)));
  const visibleStudentItems = studentItems.filter((item) => screenEnabled(screenKeyForPath(item.to)));
  const currentScreen = screenKeyForPath(loc.pathname);

  return (
    <div className="app">
      {student ? <StudentSidebar /> : <TeacherSidebar />}
      <div className="main">
        <header className={`topbar ${scrolled ? 'scrolled' : ''}`}>
          {student || !workspace ? (
            <div className="grow"><Brand /></div>
          ) : (
            <WorkspaceSwitcher />
          )}
          {screenEnabled('notifications') && <button className="btn btn-ghost btn-icon" style={{ position: 'relative' }} onClick={() => nav('/notifications')} aria-label="notifications">
            <Bell size={21} />
            {unread > 0 && <span className="nav-badge" style={{ top: 2, left: 24 }}>{unread > 99 ? '99+' : unread}</span>}
          </button>}
          <UserMenu />
        </header>
        <main className="content" ref={mainRef}>
          {screenEnabled(currentScreen) ? <Outlet key={workspace?.id || 'none'} /> : <div className="card stack"><h2>Màn hình đang được ẩn</h2><p className="muted">Quản trị viên hệ thống hiện không cho phép tài khoản thông thường truy cập màn hình này.</p></div>}
          <SiteFooter />
        </main>
        {screenEnabled('ai_assistant') && <WebAssistantWidget />}
      </div>
      <BottomNav items={student ? visibleStudentItems : visibleTeacherItems} />
    </div>
  );
}
