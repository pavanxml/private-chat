import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { LockKeyhole, UserRound } from 'lucide-react';
import { SignInError, SignInField, SignInLayout, SignInSubmit } from '@/components/SignInLayout';
import { adminLogin } from '@/api/auth';
import { extractErrorMessage } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/components/Toast';

export default function AdminLoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { loginAdmin } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');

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
    <SignInLayout admin title="Admin Login" description="Enter your admin username and password.">
      <form className="sign-in-form" onSubmit={handleSubmit}>
        <SignInField icon={UserRound} label="Username" name="username" required value={username}
          onChange={(event) => setUsername(event.target.value)} autoComplete="username" autoCapitalize="none"
          spellCheck={false} placeholder="Enter your username" />
        <SignInField icon={LockKeyhole} label="Password" name="password" type="password" required value={password}
          onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" placeholder="Enter your password" />
        <SignInError message={error} />
        <SignInSubmit loading={loading} />
      </form>
    </SignInLayout>
  );
}
