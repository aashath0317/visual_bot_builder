import React, { useState } from 'react';
import { X, Mail, Lock, LogIn, AlertCircle, KeyRound, ArrowLeft } from 'lucide-react';
import { GoogleOAuthProvider, GoogleLogin } from '@react-oauth/google';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '1032992808612-anjnvceqmf5ma4tou9n0jme21tpginds.apps.googleusercontent.com';

const LoginModalContent = ({ isOpen, onClose, onLoginSuccess }) => {
  const [step, setStep] = useState('credentials'); // 'credentials' | '2fa' | 'verification'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code2fa, setCode2fa] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [tempToken, setTempToken] = useState(null);
  const [pendingUser, setPendingUser] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  if (!isOpen) return null;

  const handleCredentialsSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch('https://api.fydblock.com/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json();

      if (!response.ok) throw new Error(data.message || 'Login failed');

      if (data.requires2FA) {
        setTempToken(data.tempToken);
        setStep('2fa');
      } else if (data.requires_device_verification || data.user?.requires_verification) {
        setTempToken(data.token);
        setPendingUser(data.user);
        setStep('verification');
      } else {
        onLoginSuccess(data.token, data.user);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handle2FASubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch('https://api.fydblock.com/api/auth/verify-2fa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tempToken, code: code2fa }),
      });
      const data = await response.json();

      if (!response.ok) throw new Error(data.message || 'Invalid 2FA code');

      if (data.requires_device_verification || data.user?.requires_verification) {
        setTempToken(data.token);
        setPendingUser(data.user);
        setStep('verification');
      } else {
        onLoginSuccess(data.token, data.user);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerificationSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch('https://api.fydblock.com/api/auth/verify-email', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${tempToken}`
        },
        body: JSON.stringify({ code: verifyCode }),
      });
      const data = await response.json();

      if (!response.ok) throw new Error(data.message || 'Invalid verification code');

      // On success, pendingUser is now verified
      const verifiedUser = { ...pendingUser, is_verified: true, requires_verification: false };
      onLoginSuccess(tempToken, verifiedUser);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSuccess = async (credentialResponse) => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await fetch('https://api.fydblock.com/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: credentialResponse.credential }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Google Auth failed');
      
      if (data.requires2FA) {
        setTempToken(data.tempToken);
        setStep('2fa');
      } else if (data.requires_device_verification || data.user?.requires_verification) {
        setTempToken(data.token);
        setPendingUser(data.user);
        setStep('verification');
      } else {
        onLoginSuccess(data.token, data.user);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[#0A0E11]/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-sm bg-[#0E1418] border border-white/[0.08] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-5 border-b border-white/[0.06] flex items-center justify-between bg-black/20">
          <div className="flex items-center gap-2">
            {(step === '2fa' || step === 'verification') && (
               <button onClick={() => setStep('credentials')} className="mr-2 p-1 hover:bg-white/5 rounded transition-colors text-gray-500 hover:text-white">
                 <ArrowLeft size={16} />
               </button>
            )}
            <LogIn size={16} className="text-[#00FF9D]" />
            <h2 className="text-white text-sm font-bold tracking-wide uppercase">
              {step === '2fa' ? 'Two-Factor Auth' : step === 'verification' ? 'Email Verification' : 'Authenticate'}
            </h2>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-white/5 rounded-lg transition-colors text-gray-500 hover:text-white">
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6">
          <p className="text-gray-400 text-xs mb-6 leading-relaxed">
            {step === '2fa' 
              ? 'Enter the 6-digit code from your authenticator app.'
              : step === 'verification'
              ? 'We sent a verification code to your email. Please enter it below to authorize this device.'
              : <>Please log in to your Fydblock account to securely publish. Don't have an account? <a href="https://www.fydblock.com/signup" target="_blank" rel="noreferrer" className="text-[#00FF9D] hover:underline">Register on Dashboard</a></>}
          </p>

          {step === 'credentials' ? (
            <form onSubmit={handleCredentialsSubmit} className="space-y-4">
              <div>
                <label className="text-gray-500 text-[10px] uppercase tracking-wider font-bold block mb-1.5">Email Address</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none"><Mail size={14} className="text-gray-500" /></div>
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full bg-white/[0.02] border border-white/[0.06] rounded-xl pl-9 pr-4 py-2.5 text-xs text-white outline-none focus:border-[#00FF9D]/40 focus:bg-white/[0.04] transition-all" placeholder="admin@fydblock.com" required />
                </div>
              </div>
              <div>
                <label className="text-gray-500 text-[10px] uppercase tracking-wider font-bold block mb-1.5">Password</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none"><Lock size={14} className="text-gray-500" /></div>
                  <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full bg-white/[0.02] border border-white/[0.06] rounded-xl pl-9 pr-4 py-2.5 text-xs text-white outline-none focus:border-[#00FF9D]/40 focus:bg-white/[0.04] transition-all" placeholder="••••••••" required />
                </div>
              </div>

              {error && (
                <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl">
                  <AlertCircle size={14} className="text-red-400 shrink-0" />
                  <span className="text-red-400 text-[10px] font-medium">{error}</span>
                </div>
              )}

              <button type="submit" disabled={isLoading} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-[#00FF9D]/10 border border-[#00FF9D]/25 text-[#00FF9D] text-xs font-bold hover:bg-[#00FF9D]/20 transition-all shadow-[0_0_20px_rgba(0,255,157,0.1)] mt-2 disabled:opacity-50">
                {isLoading ? 'Authenticating...' : <><LogIn size={14} /> Login to Publish</>}
              </button>

              <div className="relative flex py-4 items-center">
                <div className="flex-grow border-t border-white/[0.06]"></div>
                <span className="flex-shrink-0 mx-4 text-gray-500 text-[10px] font-bold">OR</span>
                <div className="flex-grow border-t border-white/[0.06]"></div>
              </div>

              <div className="flex justify-center">
                <GoogleLogin
                  onSuccess={handleGoogleSuccess}
                  onError={() => setError('Google Login Failed')}
                  theme="filled_black"
                  shape="circle"
                  size="large"
                  text="continue_with"
                />
              </div>
            </form>
          ) : step === '2fa' ? (
            <form onSubmit={handle2FASubmit} className="space-y-4">
              <div>
                <label className="text-gray-500 text-[10px] uppercase tracking-wider font-bold block mb-1.5">6-Digit Authenticator Code</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none"><KeyRound size={14} className="text-gray-500" /></div>
                  <input type="text" maxLength={6} value={code2fa} onChange={(e) => setCode2fa(e.target.value.replace(/\D/g, ''))} className="w-full bg-white/[0.02] border border-white/[0.06] rounded-xl pl-9 pr-4 py-2.5 text-xs text-white outline-none focus:border-[#00FF9D]/40 focus:bg-white/[0.04] transition-all tracking-widest text-center" placeholder="123456" required />
                </div>
              </div>

              {error && (
                <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl">
                  <AlertCircle size={14} className="text-red-400 shrink-0" />
                  <span className="text-red-400 text-[10px] font-medium">{error}</span>
                </div>
              )}

              <button type="submit" disabled={isLoading || code2fa.length !== 6} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-[#00FF9D]/10 border border-[#00FF9D]/25 text-[#00FF9D] text-xs font-bold hover:bg-[#00FF9D]/20 transition-all shadow-[0_0_20px_rgba(0,255,157,0.1)] mt-2 disabled:opacity-50">
                {isLoading ? 'Verifying...' : 'Verify 2FA'}
              </button>
            </form>
          ) : step === 'verification' ? (
            <form onSubmit={handleVerificationSubmit} className="space-y-4">
              <div>
                <label className="text-gray-500 text-[10px] uppercase tracking-wider font-bold block mb-1.5">6-Digit Email Code</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none"><Mail size={14} className="text-gray-500" /></div>
                  <input type="text" maxLength={6} value={verifyCode} onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ''))} className="w-full bg-white/[0.02] border border-white/[0.06] rounded-xl pl-9 pr-4 py-2.5 text-xs text-white outline-none focus:border-[#00FF9D]/40 focus:bg-white/[0.04] transition-all tracking-widest text-center" placeholder="123456" required />
                </div>
              </div>

              {error && (
                <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl">
                  <AlertCircle size={14} className="text-red-400 shrink-0" />
                  <span className="text-red-400 text-[10px] font-medium">{error}</span>
                </div>
              )}

              <button type="submit" disabled={isLoading || verifyCode.length !== 6} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-[#00FF9D]/10 border border-[#00FF9D]/25 text-[#00FF9D] text-xs font-bold hover:bg-[#00FF9D]/20 transition-all shadow-[0_0_20px_rgba(0,255,157,0.1)] mt-2 disabled:opacity-50">
                {isLoading ? 'Verifying...' : 'Verify Device'}
              </button>
            </form>
          ) : null}
        </div>
      </div>
    </div>
  );
};

const LoginModal = (props) => (
  <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
    <LoginModalContent {...props} />
  </GoogleOAuthProvider>
);

export default LoginModal;
