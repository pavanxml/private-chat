import { useState, type FormEvent } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import Input from '@/components/Input';
import Button from '@/components/Button';
import ThemeToggle from '@/components/ThemeToggle';
import { adminLogin } from '@/api/auth';
import { extractErrorMessage } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/components/Toast';

export default function AdminLoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { loginAdmin } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!username.trim() || !password.trim()) {
      setError('Please enter both username and password.');
      return;
    }

    setLoading(true);
    try {
      const result = await adminLogin(username.trim(), password);
      loginAdmin(result.token, result.admin.username);
      showToast('Welcome back, admin.', 'success');
      navigate('/admin/dashboard');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="admin-sign-in">
      <div className="join-top">
        <Link to="/"><ArrowLeft size={16} /> Guest access</Link>
        <ThemeToggle />
      </div>

      <main className="join-form-wrap">
        <div className="join-form-icon">
          <ShieldCheck size={24} />
        </div>
        <h1>Admin access</h1>
        <p className="join-intro">Sign in to manage rooms, invites, and participants.</p>
        <form onSubmit={handleSubmit} className="join-form">
          <Input
            label="Username"
            placeholder="admin"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
          />
          <Input
            label="Password"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <p className="join-error" role="alert">{error}</p>}
          <Button type="submit" isLoading={loading} className="join-submit">
            Sign In
          </Button>
        </form>
      </main>
    </div>
  );
}
