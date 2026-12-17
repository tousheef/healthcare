import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { WORKFLOW_STAGES } from '../types/claim';
import { BrandLogo } from './BrandLogo';

export function SignInScreen() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGoogleSignIn() {
    setLoading(true);
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in with Google.';
      setError(msg);
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col justify-center py-12 px-6">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-8 flex flex-col justify-between">
          <div>
            <div className="mb-5">
              <BrandLogo variant="full" />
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
          <h2 className="text-xl font-semibold text-slate-900 mb-2">
            Coordinator Sign In
          </h2>
          <p className="text-sm text-slate-600 mb-6">
            Sign in with your verified Google account to access your hospital TPA claims workspace.
          </p>

          {error && (
            <div className="mb-5 p-3 border border-red-200 bg-red-50 rounded-lg text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>{loading ? 'Signing in...' : 'Continue with Google'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <p className="mt-4 text-xs text-slate-500 leading-relaxed">
            Every claim update records a timestamped audit entry for TPA query resolution, POD tracking, and UTR settlement verification.
          </p>
        </div>
      </div>
    </div>
  );
}
