import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { ArrowRight, Eye, EyeOff, KeyRound, ShieldCheck, UserPlus, X } from 'lucide-react';
import { auth } from '../firebase';
import { normalizeAuthIdentifier } from '../lib/authIdentifier';
import { updateUserDisplayName } from '../lib/claimsService';
import { WORKFLOW_STAGES } from '../types/claim';
import { BrandLogo } from './BrandLogo';
import { Animated3DBackground } from './Animated3DBackground';

type AuthMode = 'SIGN_IN' | 'SIGN_UP';

function mapAuthError(err: unknown, mode: AuthMode): string {
  const code = (err as { code?: string } | null)?.code || '';
  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
    return 'Login ID / Password sign-in is not enabled yet in Firebase Console. Ask Admin to enable Email/Password under Authentication → Sign-in method.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Invalid Login ID / Email or Password. Please check and try again.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'This Login ID or Email is already registered. Please switch to Sign In.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid Login ID (letters/numbers) or Email address.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a moment before trying again.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return mode === 'SIGN_UP'
    ? 'Unable to create account right now.'
    : 'Unable to sign in right now.';
}

export function SignInScreen() {
  const [mode, setMode] = useState<AuthMode>('SIGN_IN');
  const [fullName, setFullName] = useState('');
  const [loginIdOrEmail, setLoginIdOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activePolicy, setActivePolicy] = useState<'privacy' | 'terms' | 'compliance' | null>(null);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setError(null);
    setPassword('');
    setConfirmPassword('');
  }

  async function handleCredentialSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    let normalized;
    try {
      normalized = normalizeAuthIdentifier(loginIdOrEmail);
    } catch (validationErr) {
      setError(
        validationErr instanceof Error
          ? validationErr.message
          : 'Please enter a valid Login ID or Email.',
      );
      return;
    }

    if (mode === 'SIGN_UP') {
      const cleanName = fullName.trim();
      if (cleanName.length < 2) {
        setError('Please enter your Full Name.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Password and Confirm Password do not match.');
        return;
      }

      setLoading(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, normalized.authEmail, password);
        await updateProfile(cred.user, { displayName: cleanName.slice(0, 120) });
        await updateUserDisplayName(cred.user.uid, cleanName);
      } catch (err) {
        setError(mapAuthError(err, 'SIGN_UP'));
        setLoading(false);
      }
      return;
    }

    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, normalized.authEmail, password);
    } catch (err) {
      setError(mapAuthError(err, 'SIGN_IN'));
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen relative overflow-hidden bg-gradient-to-br from-teal-950 via-slate-900 to-cyan-950 text-slate-900 flex flex-col justify-center py-10 px-6">
      <Animated3DBackground />

      <div className="relative z-10 max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-8 flex flex-col justify-between">
          <div>
            <div className="mb-5">
              <BrandLogo variant="full" />
            </div>
            <div className="flex items-center gap-3 mb-4">
              <div className="relative flex items-center justify-center w-11 h-11 bg-teal-50 border border-teal-200 rounded-xl shadow-xs">
                <ShieldCheck className="w-6 h-6 text-teal-700 animate-pulse" />
                <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-teal-600"></span>
                </span>
              </div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold rounded-full animate-pulse">
                <span className="w-2 h-2 rounded-full bg-teal-600 animate-ping"></span>
                Secure TPA Portal · Live Monitoring
              </div>
            </div>
            <p className="text-xs font-semibold text-teal-700 tracking-wide uppercase mb-2">
              HEALTHCARE SOLUTIONS · Cashless &amp; Reimbursement TPA Desk
            </p>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight text-balance mb-3">
              TPA Claims &amp; Settlement Portal
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed max-w-xl mb-8">
              Manage every hospital insurance claim across the complete 8-stage TPA lifecycle — from admission entry and pre-authorization queries to discharge billing, portal or courier dispatch, and UTR settlement reconciliation.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 border-t border-slate-200 pt-6">
              {WORKFLOW_STAGES.map((item) => (
                <div key={item.stage} className="text-sm text-slate-700 font-medium">
                  {item.shortTitle}
                </div>
              ))}
            </div>
          </div>

          <div className="mt-8 pt-5 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
            <span>Role-scoped Firestore persistence with immutable stage audit trails</span>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-8 flex flex-col justify-center">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg mb-5">
            <button
              type="button"
              disabled={loading}
              onClick={() => switchMode('SIGN_IN')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'SIGN_IN'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              Sign In
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => switchMode('SIGN_UP')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'SIGN_UP'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              Sign Up
            </button>
          </div>

          <h2 className="text-xl font-semibold text-slate-900 mb-1">
            {mode === 'SIGN_IN' ? 'Portal Sign In' : 'Create User Account'}
          </h2>
          <p className="text-xs text-slate-600 mb-5 leading-relaxed">
            {mode === 'SIGN_IN'
              ? 'Sign in with your Login ID & Password (without Gmail) or continue with Google.'
              : 'Register with a Login ID or Email and Password — no Gmail required. Admin approval opens your portal.'}
          </p>

          {error && (
            <div className="mb-4 p-3 border border-red-200 bg-red-50 rounded-lg text-xs text-red-700 leading-relaxed">
              {error}
            </div>
          )}

          <form onSubmit={handleCredentialSubmit} className="space-y-3.5">
            {mode === 'SIGN_UP' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  disabled={loading}
                  placeholder="e.g. Priya Verma"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Login ID or Email *
              </label>
              <input
                type="text"
                required
                autoComplete="username"
                maxLength={200}
                disabled={loading}
                placeholder="e.g. apollo_desk or staff@hospital.com"
                value={loginIdOrEmail}
                onChange={(e) => setLoginIdOrEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Enter any Login ID (3–32 chars) or Email — Gmail is not required.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Password *
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'SIGN_UP' ? 'new-password' : 'current-password'}
                  minLength={6}
                  maxLength={128}
                  disabled={loading}
                  placeholder={mode === 'SIGN_UP' ? 'Minimum 6 characters' : 'Enter your password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-3 pr-10 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'SIGN_UP' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Confirm Password *
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  minLength={6}
                  maxLength={128}
                  disabled={loading}
                  placeholder="Re-enter password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-gradient-to-r from-teal-700 via-teal-600 to-cyan-700 hover:from-teal-800 hover:to-cyan-800 disabled:opacity-60 rounded-xl shadow-lg shadow-teal-700/25 transition-all duration-300 transform hover:scale-[1.02] hover:shadow-xl hover:shadow-teal-700/40 active:scale-[0.98] relative overflow-hidden group cursor-pointer whitespace-nowrap"
            >
              <span className="absolute inset-0 w-full h-full bg-white/20 transform -skew-x-12 -translate-x-full group-hover:translate-x-full transition-transform duration-1000"></span>
              <span className="relative z-10 flex items-center gap-2">
                {loading
                  ? mode === 'SIGN_UP'
                    ? 'Creating Account...'
                    : 'Signing in...'
                  : mode === 'SIGN_UP'
                    ? 'Sign Up & Request Access'
                    : 'Sign In'}
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </span>
            </button>
          </form>

          <p className="mt-6 text-[11px] text-slate-500 leading-relaxed">
            {mode === 'SIGN_UP'
              ? 'After creating your account, the administrator will review and approve your login access.'
              : 'Every claim update records a timestamped audit entry for TPA query resolution, POD tracking, and UTR settlement verification.'}
          </p>
        </div>
      </div>

      <div className="relative z-10 max-w-5xl w-full mx-auto mt-6 text-center text-xs text-teal-200/80 flex flex-wrap items-center justify-center gap-3">
        <span>© {new Date().getFullYear()} Healthcare Solutions TPA Portal. All rights reserved.</span>
        <span>·</span>
        <button
          type="button"
          onClick={() => setActivePolicy('privacy')}
          className="hover:text-white underline cursor-pointer"
        >
          Privacy Policy
        </button>
        <span>·</span>
        <button
          type="button"
          onClick={() => setActivePolicy('terms')}
          className="hover:text-white underline cursor-pointer"
        >
          Terms of Service
        </button>
        <span>·</span>
        <button
          type="button"
          onClick={() => setActivePolicy('compliance')}
          className="hover:text-white underline cursor-pointer"
        >
          Security &amp; Compliance
        </button>
      </div>

      {activePolicy && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto text-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {activePolicy === 'privacy' && 'Privacy Policy & Data Protection'}
                {activePolicy === 'terms' && 'Terms of Service'}
                {activePolicy === 'compliance' && 'TPA Security & IRDAI Compliance'}
              </h3>
              <button
                type="button"
                onClick={() => setActivePolicy(null)}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-xs text-slate-600 space-y-3 leading-relaxed">
              {activePolicy === 'privacy' && (
                <>
                  <p>
                    Healthcare Solutions TPA Portal respects and protects patient health information (PHI), UHID records, and insurance policy credentials. All records are securely encrypted in transit and at rest using Firestore enterprise security standards.
                  </p>
                  <p>
                    Data access is strictly role-scoped, ensuring that hospital coordinators only view claims belonging to their assigned facility, while administrators oversee multi-hospital SLA metrics and settlements.
                  </p>
                </>
              )}
              {activePolicy === 'terms' && (
                <>
                  <p>
                    By accessing this portal, users agree to maintain strict confidentiality of all medical claims, pre-authorization approvals, discharge summaries, and UTR settlement details in accordance with healthcare industry standards.
                  </p>
                  <p>
                    Unauthorized access or distribution of patient records is strictly prohibited and subject to institutional audit trails.
                  </p>
                </>
              )}
              {activePolicy === 'compliance' && (
                <>
                  <p>
                    This platform adheres to Indian Insurance Regulatory and Development Authority (IRDAI) guidelines and digital health data security practices.
                  </p>
                  <p>
                    Every workflow transition—from Stage 1 Patient Entry to Stage 8 Settlement Reconciliation—creates an immutable timestamped audit trail with user signatures and transaction references.
                  </p>
                </>
              )}
            </div>
            <div className="border-t border-slate-200 pt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setActivePolicy(null)}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                Close Policy
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
