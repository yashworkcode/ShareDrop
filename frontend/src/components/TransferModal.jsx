import { X, ArrowDownLeft, ArrowUpRight, CheckCircle2, XCircle, Loader2, File as FileIcon, ShieldCheck, HardDrive } from 'lucide-react';
import { useTransfer } from '../context/TransferContext';
import { formatBytes, formatSpeed, formatTime } from '../utils/format';

function statusInfo(status) {
  const map = {
    requesting: { label: 'Sending request...', tone: 'text-white/70' },
    'waiting-accept': { label: 'Waiting for acceptance...', tone: 'text-amber-300' },
    connecting: { label: 'Connecting securely...', tone: 'text-brand-300' },
    transferring: { label: 'Transferring files...', tone: 'text-brand-300' },
    finalizing: { label: 'Finishing up — waiting for the receiver to save the files...', tone: 'text-brand-300' },
    completed: { label: 'Transfer complete', tone: 'text-emerald-300' },
    failed: { label: 'Transfer failed', tone: 'text-red-300' },
    cancelled: { label: 'Transfer cancelled', tone: 'text-white/60' },
    rejected: { label: 'Request declined', tone: 'text-white/60' },
  };
  return map[status] || { label: status, tone: 'text-white/70' };
}

export default function TransferModal() {
  const { incomingRequest, acceptIncoming, rejectIncoming, activeTransfer, cancelTransfer, dismissTransfer, notice } = useTransfer();

  const toast = notice ? (
    <div className="fixed top-5 right-5 z-[60] max-w-sm panel px-4 py-3 bg-[#18181a] shadow-soft border-white/10">
      <p className={`text-sm ${notice.type === 'error' ? 'text-red-200' : 'text-white/85'}`}>{notice.message}</p>
    </div>
  ) : null;

  const incomingModal = incomingRequest ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-lg panel p-6 bg-[#141416] shadow-soft">
        <div className="flex items-start gap-4">
          <div className="h-11 w-11 rounded-2xl bg-brand-500/15 border border-brand-500/30 flex items-center justify-center flex-shrink-0">
            <ArrowDownLeft className="h-5 w-5 text-brand-400" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-white">Incoming file request</h2>
            <p className="text-sm text-white/55 mt-1">
              <span className="text-white font-medium">@{incomingRequest.fromUsername}</span> wants to send you files.
            </p>
          </div>
        </div>

        <div className="mt-5 rounded-xl border border-white/10 bg-white/[0.02] p-4">
          <div className="flex items-center justify-between text-sm mb-3">
            <span className="text-white/60">Files</span>
            <span className="text-white/80">{incomingRequest.files?.length || 0} item(s)</span>
          </div>
          <div className="max-h-44 overflow-auto space-y-2 pr-1">
            {(incomingRequest.files || []).map((f, i) => (
              <div key={`${f.name}-${i}`} className="flex items-center gap-3 text-sm">
                <FileIcon className="h-4 w-4 text-white/40 flex-shrink-0" />
                <span className="text-white/85 truncate flex-1">{f.name}</span>
                <span className="text-white/40 flex-shrink-0">{formatBytes(f.size || 0)}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between text-sm">
            <span className="text-white/50">Total size</span>
            <span className="text-white font-medium">{formatBytes((incomingRequest.files || []).reduce((a, f) => a + (f.size || 0), 0))}</span>
          </div>
        </div>

        <p className="mt-4 text-xs text-white/40">
          Only accept files from people you trust. Files transfer directly over WebRTC and are not stored on the server.
          {' '}When you accept, your browser may ask where to save the file. Keep this tab open until the transfer finishes.
        </p>

        <div className="mt-6 flex items-center justify-end gap-3">
          <button onClick={rejectIncoming} className="btn-secondary">Decline</button>
          <button onClick={acceptIncoming} className="btn-primary">Accept & receive</button>
        </div>
      </div>
    </div>
  ) : null;

  const transferModal = activeTransfer ? (
    <TransferProgressModal transfer={activeTransfer} onCancel={cancelTransfer} onDismiss={dismissTransfer} />
  ) : null;

  return (
    <>
      {toast}
      {incomingModal}
      {transferModal}
    </>
  );
}

function TransferProgressModal({ transfer, onCancel, onDismiss }) {
  const { status, direction, peer, files, totalBytes, bytesTransferred, startedAt, currentFileName, error, fileResults, saveMode, saveDescription } = transfer;
  const info = statusInfo(status);
  const isDone = ['completed', 'failed', 'cancelled', 'rejected'].includes(status);
  const isActive = ['requesting', 'waiting-accept', 'connecting', 'transferring', 'finalizing'].includes(status);

  const progress = totalBytes > 0 ? Math.min(100, (bytesTransferred / totalBytes) * 100) : 0;
  const elapsed = startedAt ? (Date.now() - startedAt) / 1000 : 0;
  const speed = elapsed > 0.5 ? bytesTransferred / elapsed : 0;
  const remaining = speed > 0 ? (totalBytes - bytesTransferred) / speed : null;

  const Icon = direction === 'sending' ? ArrowUpRight : ArrowDownLeft;
  const title = direction === 'sending' ? `Sending to @${peer}` : `Receiving from @${peer}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-lg panel p-6 bg-[#141416] shadow-soft">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className={`h-11 w-11 rounded-2xl border flex items-center justify-center flex-shrink-0 ${
              status === 'completed' ? 'bg-emerald-500/10 border-emerald-500/30' :
              status === 'failed' ? 'bg-red-500/10 border-red-500/30' :
              'bg-brand-500/10 border-brand-500/30'
            }`}>
              {status === 'completed' ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> :
               status === 'failed' || status === 'cancelled' || status === 'rejected' ? <XCircle className="h-5 w-5 text-red-300" /> :
               <Icon className="h-5 w-5 text-brand-400" />}
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">{title}</h2>
              <p className={`text-sm mt-1 ${info.tone} flex items-center gap-2`}>
                {isActive && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {info.label}
              </p>
            </div>
          </div>
          {isDone && (
            <button onClick={onDismiss} className="p-2 text-white/40 hover:text-white transition" aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="mt-6 space-y-4">
          <div>
            <div className="flex items-center justify-between text-sm mb-2">
              <span className="text-white/55">Progress</span>
              <span className="text-white/80">{Math.round(progress)}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${status === 'failed' ? 'bg-red-400' : status === 'completed' ? 'bg-emerald-400' : 'bg-brand-500'}`}
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
              <div className="text-xs text-white/40 mb-1">Transferred</div>
              <div className="text-white">{formatBytes(bytesTransferred || 0)} <span className="text-white/40">/ {formatBytes(totalBytes || 0)}</span></div>
            </div>
            <div className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
              <div className="text-xs text-white/40 mb-1">Speed</div>
              <div className="text-white">{status === 'transferring' ? formatSpeed(speed) : '—'}</div>
            </div>
            <div className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
              <div className="text-xs text-white/40 mb-1">Time remaining</div>
              <div className="text-white">{status === 'transferring' ? formatTime(remaining) : '—'}</div>
            </div>
            <div className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
              <div className="text-xs text-white/40 mb-1">Files</div>
              <div className="text-white">{files?.length || 0}</div>
            </div>
          </div>

          {currentFileName && status === 'transferring' && (
            <div className="text-xs text-white/45 truncate">Current file: <span className="text-white/70">{currentFileName}</span></div>
          )}

          {direction === 'receiving' && saveMode && (
            <div className={`flex items-start gap-2 text-xs ${saveMode === 'memory' ? 'text-amber-300/80' : 'text-white/45'}`}>
              <HardDrive className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
              <span>
                {saveDescription || (saveMode === 'disk' ? 'Saving directly to disk.' : saveMode === 'opfs' ? 'Streaming to browser storage, then downloading.' : 'Holding the file in memory.')}
                {saveMode === 'memory' ? ' Keep this tab open; very large files may fail. Chrome or Edge on a computer is best for big files.' : ''}
              </span>
            </div>
          )}

          {Array.isArray(fileResults) && fileResults.length > 0 && (
            <div className="rounded-xl border border-white/8 bg-white/[0.02] p-3 space-y-2">
              <div className="text-xs text-white/40 flex items-center gap-2"><ShieldCheck className="h-3.5 w-3.5" /> File integrity</div>
              {fileResults.map((r, i) => (
                <div key={`${r.name}-${i}`} className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-white/75 truncate">{r.name}</span>
                  <span className={r.verified === true ? 'text-emerald-300' : r.verified === false ? 'text-red-300' : 'text-white/40'}>
                    {r.verified === true ? 'Verified' : r.verified === false ? 'Corrupted' : 'Not checked'}
                  </span>
                </div>
              ))}
            </div>
          )}

          {error && isDone && status !== 'completed' && (
            <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div>
          )}

          {status === 'completed' && (
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
              {direction === 'receiving'
                ? (saveMode === 'disk' ? 'Files were received and saved to the location you chose.' : 'Files were received. Your browser has downloaded them to your Downloads folder.')
                : 'Files were sent successfully.'}
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          {isActive && <button onClick={onCancel} className="btn-secondary">Cancel transfer</button>}
          {isDone && <button onClick={onDismiss} className="btn-primary">Done</button>}
        </div>
      </div>
    </div>
  );
}
