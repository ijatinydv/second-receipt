export interface GateResult {
  revision: string;
  status: string;
  analysisId: string;
}

const ANALYSES_URL =
  'https://sonarcloud.io/api/project_analyses/search?project=ijatinydv_second-receipt&ps=1';
const QUALITY_GATE_URL =
  'https://sonarcloud.io/api/qualitygates/project_status?analysisId=';
const REQUEST_TIMEOUT_MS = 10_000;

interface AnalysesResponse {
  analyses?: Array<{
    revision?: unknown;
    key?: unknown;
  }>;
}

interface QualityGateResponse {
  projectStatus?: {
    status?: unknown;
  };
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`SonarCloud request failed: ${response.status}`);
  return (await response.json()) as T;
}

export async function readGate(revision: string): Promise<GateResult> {
  try {
    const analyses = await fetchJson<AnalysesResponse>(ANALYSES_URL);
    const analysis = analyses.analyses?.[0];
    if (!analysis || typeof analysis.revision !== 'string' || typeof analysis.key !== 'string') {
      return { revision, status: 'UNKNOWN', analysisId: '' };
    }
    if (analysis.revision !== revision) {
      return { revision, status: 'STALE', analysisId: analysis.key };
    }

    const gate = await fetchJson<QualityGateResponse>(
      `${QUALITY_GATE_URL}${encodeURIComponent(analysis.key)}`,
    );
    const status = gate.projectStatus?.status;
    return {
      revision,
      status: typeof status === 'string' ? status : 'UNKNOWN',
      analysisId: analysis.key,
    };
  } catch {
    return { revision, status: 'UNKNOWN', analysisId: '' };
  }
}
