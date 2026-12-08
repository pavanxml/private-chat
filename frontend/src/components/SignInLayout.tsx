import { useEffect, useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CircleAlert, Eye, EyeOff, LoaderCircle, MessageCircle, MessageCircleMore, ShieldCheck, type LucideIcon } from 'lucide-react';
import './sign-in.css';
import { warmAuthBackend } from '@/api/auth';

interface LayoutProps {
  admin?: boolean;
  backToGuest?: boolean;
  title: string;
  description: string;
  children: ReactNode;
}
export function SignInLayout({ admin = false, backToGuest = admin, title, description, children }: LayoutProps) {
  useEffect(() => {
    const controller = new AbortController();
    void warmAuthBackend(controller.signal).catch(() => {});
    return () => controller.abort();
  }, []);

  return (
    <main className="sign-in">
      <header className="sign-in-brand">
        <span className="sign-in-brand-icon" aria-hidden="true">
          <MessageCircle className="sign-in-bubble-back" />
          <MessageCircleMore className="sign-in-bubble-front" />
        </span>
        <p>Private Chat</p>
      </header>
      <section className="sign-in-card" aria-labelledby="sign-in-title">
        <h1 id="sign-in-title">{title}</h1>
        <p className="sign-in-description">{description}</p>
        {children}
      </section>
      <Link className="sign-in-route" to={backToGuest ? '/' : '/admin/login'}>
        {backToGuest ? <ArrowLeft size={15} aria-hidden="true" /> : <ShieldCheck size={15} aria-hidden="true" />}
        {backToGuest ? 'Join a room' : 'Admin login'}
      </Link>
    </main>
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; icon: LucideIcon };
export function SignInField({ label, icon: Icon, type = 'text', ...input }: FieldProps) {
  const id = useId();
  const password = type === 'password';
  const [visible, setVisible] = useState(false);
  return (
    <div className="sign-in-field">
      <label htmlFor={id}>{label}</label>
      <div className="sign-in-input">
        <Icon size={17} className="sign-in-field-icon" aria-hidden="true" />
        <input {...input} id={id} type={password && visible ? 'text' : type} />
        {password && (
          <button type="button" className="sign-in-visibility" aria-label={visible ? 'Hide password' : 'Show password'}
            onClick={() => setVisible(!visible)}>
            {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        )}
      </div>
    </div>
  );
}

export function SignInError({ message }: { message: string }) {
  if (!message) return null;
  return <p className="sign-in-error" role="alert"><CircleAlert size={17} aria-hidden="true" />{message}</p>;
}
export function SignInSubmit({ loading, label = 'Log In', waiting = 'Logging in…' }: {
  loading: boolean; label?: string; waiting?: string;
}) {
  return (
    <button className="sign-in-submit" type="submit" disabled={loading}>
      {loading && <LoaderCircle size={17} className="animate-spin" aria-hidden="true" />}
      {loading ? waiting : label}
    </button>
  );
}
