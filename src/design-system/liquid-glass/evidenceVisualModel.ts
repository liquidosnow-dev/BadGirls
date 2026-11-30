export type EvidenceState = 'verified' | 'active' | 'stale' | 'failed' | 'unverified';

export interface EvidenceVisualModel {
  state: EvidenceState;
  label: string;
  sourceRef: string | null;
  observedAt: string | null;
  freshUntil?: string | null;
  verificationMethod?: string | null;
  evidenceDigest?: string | null;
  reason?: string | null;
}

/** Presentation-only projection. The caller derives state from the authoritative verifier. */
export function projectEvidenceState(model: EvidenceVisualModel): {
  className: string;
  label: string;
  canShowVerifiedMark: boolean;
  accessibleDescription: string;
} {
  const qualifyingVerifiedEvidence =
    model.state === 'verified' &&
    Boolean(model.sourceRef) &&
    Boolean(model.observedAt) &&
    Boolean(model.verificationMethod);

  const state: EvidenceState =
    model.state === 'verified' && !qualifyingVerifiedEvidence ? 'unverified' : model.state;

  const labels: Record<EvidenceState, string> = {
    verified: 'Verified',
    active: 'In progress',
    stale: 'Stale evidence',
    failed: 'Failed',
    unverified: 'Unverified',
  };
  const reasons: Record<EvidenceState, string> = {
    verified: 'Verification passed and a source reference is available.',
    active: 'The operation is currently in progress.',
    stale: 'The evidence is outside its freshness window.',
    failed: model.reason ? 'Verification failed: ' + model.reason : 'Verification failed.',
    unverified: model.reason ?? 'No qualifying verification evidence is available.',
  };
  return {
    className: 'los-evidence los-evidence--' + state,
    label: model.label || labels[state],
    canShowVerifiedMark: state === 'verified',
    accessibleDescription: [
      labels[state], reasons[state],
      model.sourceRef ? 'Evidence reference ' + model.sourceRef + '.' : 'No evidence reference.',
      model.observedAt ? 'Observed at ' + model.observedAt + '.' : 'Observation time unavailable.',
      model.verificationMethod ? 'Method ' + model.verificationMethod + '.' : '',
    ].filter(Boolean).join(' '),
  };
}
