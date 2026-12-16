import { useState } from 'react';
import { signOut } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { Clock, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { auth, db } from '../firebase';
import { formatAuthIdentifierForDisplay } from '../lib/authIdentifier';
import { requestUserAccessAgain } from '../lib/claimsService';
import type { UserAccessStatus } from '../types/claim';
import { BrandLogo } from './BrandLogo';

interface AccessPendingScreenProps {
  uid: string;
  displayName: string;
  email: string;
  accessStatus: UserAccessStatus;
}

export function AccessPendingScreen({
  uid,
  displayName,
  email,
  accessStatus,
}: AccessPendingScreenProps) {
  const [checking, setChecking] = useState(false);
  const [reRequesting, setReRequesting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const isRejected = accessStatus === 'REJECTED';

  async function handleCheckStatus() {
    setChecking(true);
    setStatusMessage(null);
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      const data = snap.data() as { accessStatus?: UserAccessStatus } | undefined;
      if (data?.accessStatus === 'APPROVED') {
        setStatusMessage('Access approved. Opening workspace...');
      } else if (data?.accessStatus === 'REJECTED') {
        setStatusMessage('Your login request is currently declined by the administrator.');
      } else {
        setStatusMessage('Still awaiting administrator approval. The portal will open automatically once approved.');
      }
    } catch {
      setStatusMessage('Unable to refresh status right now. Please try again in a moment.');
    } finally {
      setChecking(false);
    }
  }

  async function handleRequestAgain() {
    setReRequesting(true);
    setStatusMessage(null);
    try {
      await requestUserAccessAgain(uid);
      setStatusMessage('Access request re-submitted to the administrator.');
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Unable to re-submit access request.',
      );
    } finally {
      setReRequesting(false);
    }
  }

  return (
    <div className="min-h-screen hs-canvas flex flex-col justify-center py-12 px-6">
      <div className="max-w-lg w-full mx-auto bg-white border border-slate-200 rounded-xl p-8 space-y-6">
        <div className="border-b border-slate-200 pb-5">
          <BrandLogo variant="full" />
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-teal-700">
            {isRejected ? (
              <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" />
            ) : (
              <Clock className="w-4 h-4 text-amber-700 shrink-0" />
            )}
            <span className={isRejected ? 'text-red-700' : 'text-amber-700'}>
              {isRejected ? 'Access Request Declined' : 'Administrator Approval Required'}
            </span>
          </div>

          <h1 className="text-xl font-bold text-slate-900 tracking-tight text-balance">
            {isRejected ? 'Login Access Not Approved' : 'Login Request Sent to Admin'}
          </h1>

          <p className="text-sm text-slate-600 leading-relaxed">
            {isRejected
              ? 'The Healthcare Solutions administrator has declined access for this account. If you need portal access, you can submit a new request or contact your administrator.'
              : 'Your sign-in request has been forwarded to the Healthcare Solutions administrator. As soon as the admin approves your request and assigns your hospital, this workspace will open automatically.'}
          </p>
        </div>

        <div className="border-t border-b border-slate-200 py-4 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500">Account Name</span>
            <span className="font-semibold text-slate-900 truncate">{displayName}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500">Login ID / Email</span>
            <span className="font-mono text-slate-800 truncate">
              {formatAuthIdentifierForDisplay(email)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500">Request Status</span>
            <span
              className={`font-semibold ${
                isRejected ? 'text-red-700' : 'text-amber-700'
              }`}
            >
              {isRejected ? 'Declined' : 'Pending Admin Approval'}
            </span>
          </div>
        </div>

        {statusMessage && (
          <div className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700">
            {statusMessage}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {isRejected ? (
            <button
              type="button"
              disabled={reRequesting}
              onClick={handleRequestAgain}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reRequesting ? 'animate-spin' : ''}`} />
              {reRequesting ? 'Sending Request...' : 'Request Access Again'}
            </button>
          ) : (
            <button
              type="button"
              disabled={checking}
              onClick={handleCheckStatus}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              {checking ? 'Checking...' : 'Check Approval Status'}
            </button>
          )}

          <button
            type="button"
            onClick={() => signOut(auth)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
