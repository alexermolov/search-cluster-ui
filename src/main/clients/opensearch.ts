import { BaseClusterClient } from './base'
import type { ClusterHttp } from './http'
import type { IlmIndexStatus, IlmPolicyInfo } from '../../shared/types'

/**
 * OpenSearch flavor. Shares the common REST surface implemented in
 * BaseClusterClient; override hooks here for OpenSearch-specific behavior
 * (security plugin endpoints, AWS-hosted quirks, ...).
 */
export class OpenSearchClient extends BaseClusterClient {
  constructor(http: ClusterHttp) {
    super(http, 'opensearch')
  }

  /* eslint-disable @typescript-eslint/no-explicit-any */

  /** ISM policies instead of Elasticsearch ILM (GET /_plugins/_ism/policies). */
  override async ilmPolicies(signal?: AbortSignal): Promise<IlmPolicyInfo[]> {
    const res = await this.http.request<any>(
      'GET',
      '/_plugins/_ism/policies?size=1000',
      undefined,
      signal,
    )
    const items: any[] = Array.isArray(res?.policies) ? res.policies : []
    const mapped: IlmPolicyInfo[] = items.map((p: any) => ({
        name: String(p?._id ?? ''),
        // ISM states are the analogue of ILM phases.
        phases: (Array.isArray(p?.policy?.states) ? p.policy.states : []).map((st: any) =>
          String(st?.name ?? ''),
        ),
        body: (p ?? {}) as Record<string, unknown>,
      }))
    return mapped.filter((p) => p.name !== '').sort((a, b) => a.name.localeCompare(b.name))
  }

  /** ISM explain instead of Elasticsearch ILM explain (GET /_plugins/_ism/explain/*). */
  override async ilmExplain(signal?: AbortSignal): Promise<IlmIndexStatus[]> {
    const res = await this.http.request<any>(
      'GET',
      '/_plugins/_ism/explain/*',
      undefined,
      signal,
    )
    // OpenSearch 2.x wraps the per-index entries in `indices`; 1.x returns a
    // flat map (with a `total_managed_indices` meta key alongside the indices).
    const explain: Record<string, any> =
      res?.indices != null && typeof res.indices === 'object' ? res.indices : (res ?? {})
    return Object.entries(explain)
      .filter(
        ([, v]: [string, any]) => v != null && typeof v === 'object' && v.policy_id != null,
      )
      .map(([index, v]: [string, any]) => ({
        index,
        policy: v.policy_id != null ? String(v.policy_id) : null,
        phase: nameOf(v.state),
        action: nameOf(v.action),
        step: nameOf(v.step),
        age: null,
        failedStep: nameOf(v.failed_step) ?? nameOf(v.state?.failed_step),
      }))
      .sort((a, b) => a.index.localeCompare(b.index))
  }
}

/** ISM returns `state`/`action`/`step` either as a string or as an object with a `name`. */
function nameOf(value: any): string | null {
  if (value == null) return null
  if (typeof value === 'string') return value
  if (typeof value === 'object' && value.name != null) return String(value.name)
  return null
}
