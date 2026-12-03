// Core UniProtKB REST API client. Zero runtime dependencies outside Node/Workers.
import type { FetchText } from './types.js';

export const REPO = 'uniprot-protein-biology-mcp';
export const API_BASE = 'https://rest.uniprot.org/uniprotkb';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export class InputError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'InputError';
  }
}

export interface ProteinSummary {
  accession: string;
  uniprot_id: string | null;
  reviewed: boolean;
  protein_name: string | null;
  genes: string[];
  organism: string | null;
  taxon_id: number | null;
  sequence_length: number | null;
  molecular_mass: number | null;
  annotation_score: number | null;
  function_summary: string | null;
  uniprot_url: string;
}

function parseJson<T>(raw: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error('upstream returned malformed JSON');
  }
}

export function normalizeAccession(raw: string): string {
  const acc = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{6,10}(?:-\d+)?$/.test(acc)) {
    throw new InputError(`Invalid UniProt accession "${raw}". Examples: "P01308", "P04637", "Q9Y6K9".`);
  }
  return acc;
}

function clampSize(limit?: number, fallback = 10): number {
  const n = limit ?? fallback;
  if (!Number.isInteger(n) || n < 1 || n > 50) {
    throw new InputError('limit must be an integer between 1 and 50.');
  }
  return n;
}

function extractProteinName(entry: any): string | null {
  return (
    entry.proteinDescription?.recommendedName?.fullName?.value ??
    entry.proteinDescription?.submissionNames?.[0]?.fullName?.value ??
    entry.proteinDescription?.alternativeNames?.[0]?.fullName?.value ??
    null
  );
}

function extractGenes(entry: any): string[] {
  if (!Array.isArray(entry.genes)) return [];
  const names: string[] = [];
  for (const g of entry.genes) {
    if (g.geneName?.value) names.push(String(g.geneName.value));
    if (Array.isArray(g.synonyms)) {
      for (const s of g.synonyms) {
        if (s?.value && !names.includes(String(s.value))) names.push(String(s.value));
      }
    }
  }
  return names;
}

function extractCommentTexts(entry: any, type: string): string[] {
  const comments = Array.isArray(entry.comments) ? entry.comments : [];
  const out: string[] = [];
  for (const c of comments) {
    if (c.commentType !== type) continue;
    if (Array.isArray(c.texts)) {
      for (const t of c.texts) {
        if (t?.value) out.push(String(t.value));
      }
    } else if (c.reaction?.name) {
      out.push(String(c.reaction.name));
    } else if (c.disease?.diseaseId) {
      const desc = c.disease.description ? ` - ${c.disease.description}` : '';
      out.push(`${c.disease.diseaseId}${desc}`);
    } else if (Array.isArray(c.subcellularLocations)) {
      for (const loc of c.subcellularLocations) {
        if (loc.location?.value) out.push(String(loc.location.value));
      }
    }
  }
  return out;
}

export function normalizeProteinSummary(entry: any): ProteinSummary {
  const acc = String(entry.primaryAccession ?? '');
  const funcs = extractCommentTexts(entry, 'FUNCTION');
  return {
    accession: acc,
    uniprot_id: entry.uniProtkbId ? String(entry.uniProtkbId) : null,
    reviewed: String(entry.entryType ?? '').toLowerCase().includes('reviewed (swiss-prot)'),
    protein_name: extractProteinName(entry),
    genes: extractGenes(entry),
    organism: entry.organism?.scientificName ? String(entry.organism.scientificName) : null,
    taxon_id: entry.organism?.taxonId !== undefined ? Number(entry.organism.taxonId) : null,
    sequence_length: entry.sequence?.length !== undefined ? Number(entry.sequence.length) : null,
    molecular_mass: entry.sequence?.molWeight !== undefined ? Number(entry.sequence.molWeight) : null,
    annotation_score: entry.annotationScore !== undefined ? Number(entry.annotationScore) : null,
    function_summary: funcs[0] ?? null,
    uniprot_url: `https://www.uniprot.org/uniprotkb/${acc}`,
  };
}

export async function searchProteins(
  fetchText: FetchText,
  args: {
    query: string;
    organism_id?: number;
    reviewed_only?: boolean;
    limit?: number;
  }
) {
  const q = args.query?.trim();
  if (!q) throw new InputError('query is required.');
  const size = clampSize(args.limit, 10);
  const parts = [`(${q})`];
  if (args.organism_id !== undefined) parts.push(`organism_id:${args.organism_id}`);
  if (args.reviewed_only) parts.push('reviewed:true');
  const fullQuery = parts.join(' AND ');

  const qs = new URLSearchParams({
    query: fullQuery,
    size: String(size),
    format: 'json',
  });
  const raw = await fetchText(`${API_BASE}/search?${qs.toString()}`, { cacheTtl: 1800 });
  const data = parseJson<any>(raw);
  const results = Array.isArray(data.results) ? data.results : [];
  const proteins = results.map(normalizeProteinSummary);
  return {
    summary: `Found ${proteins.length} UniProtKB protein(s) matching "${q}"${args.reviewed_only ? ' (reviewed Swiss-Prot only)' : ''}.`,
    query: fullQuery,
    proteins,
  };
}

export async function getProteinEntry(
  fetchText: FetchText,
  args: {
    accession: string;
    include_sequence?: boolean;
  }
) {
  const accession = normalizeAccession(args.accession);
  const raw = await fetchText(`${API_BASE}/${encodeURIComponent(accession)}.json`, { cacheTtl: 3600 });
  const entry = parseJson<any>(raw);
  const base = normalizeProteinSummary(entry);
  const pdbIds = Array.isArray(entry.uniProtKBCrossReferences)
    ? entry.uniProtKBCrossReferences
        .filter((x: any) => x.database === 'PDB')
        .slice(0, 15)
        .map((x: any) => String(x.id))
    : [];
  const keywords = Array.isArray(entry.keywords) ? entry.keywords.slice(0, 20).map((k: any) => String(k.name)) : [];

  return {
    summary: `${base.accession} (${base.uniprot_id ?? 'n/a'}): ${base.protein_name ?? 'Unknown protein'} in ${base.organism ?? 'unknown organism'} (${base.sequence_length ?? 0} aa).`,
    protein: {
      ...base,
      functions: extractCommentTexts(entry, 'FUNCTION'),
      subcellular_locations: extractCommentTexts(entry, 'SUBCELLULAR LOCATION'),
      diseases: extractCommentTexts(entry, 'DISEASE'),
      keywords,
      pdb_ids: pdbIds,
      ...(args.include_sequence && entry.sequence?.value ? { sequence: String(entry.sequence.value) } : {}),
    },
  };
}

export async function searchByGene(
  fetchText: FetchText,
  args: {
    gene: string;
    organism_id?: number;
    reviewed_only?: boolean;
    limit?: number;
  }
) {
  const gene = args.gene?.trim();
  if (!gene || !/^[A-Za-z0-9_\-\.]+$/.test(gene)) {
    throw new InputError(`Invalid gene symbol "${args.gene}". Examples: "TP53", "INS", "BRCA1", "EGFR".`);
  }
  const size = clampSize(args.limit, 10);
  const parts = [`gene_exact:${gene}`];
  if (args.organism_id !== undefined) parts.push(`organism_id:${args.organism_id}`);
  if (args.reviewed_only ?? true) parts.push('reviewed:true');
  const fullQuery = parts.join(' AND ');

  const qs = new URLSearchParams({
    query: fullQuery,
    size: String(size),
    format: 'json',
  });
  const raw = await fetchText(`${API_BASE}/search?${qs.toString()}`, { cacheTtl: 1800 });
  const data = parseJson<any>(raw);
  const results = Array.isArray(data.results) ? data.results : [];
  const proteins = results.map(normalizeProteinSummary);
  return {
    summary: `Found ${proteins.length} UniProtKB protein(s) for gene ${gene}.`,
    gene,
    query: fullQuery,
    proteins,
  };
}

export async function searchByOrganism(
  fetchText: FetchText,
  args: {
    organism: string | number;
    query?: string;
    reviewed_only?: boolean;
    limit?: number;
  }
) {
  const rawOrg = String(args.organism ?? '').trim();
  if (!rawOrg) throw new InputError('organism (name or NCBI taxonomy ID) is required.');
  const size = clampSize(args.limit, 10);
  const orgExpr = /^\d+$/.test(rawOrg) ? `organism_id:${rawOrg}` : `organism_name:"${rawOrg.replace(/"/g, '')}"`;
  const parts = [orgExpr];
  if (args.query?.trim()) parts.push(`(${args.query.trim()})`);
  if (args.reviewed_only ?? true) parts.push('reviewed:true');
  const fullQuery = parts.join(' AND ');

  const qs = new URLSearchParams({
    query: fullQuery,
    size: String(size),
    format: 'json',
  });
  const raw = await fetchText(`${API_BASE}/search?${qs.toString()}`, { cacheTtl: 1800 });
  const data = parseJson<any>(raw);
  const results = Array.isArray(data.results) ? data.results : [];
  const proteins = results.map(normalizeProteinSummary);
  return {
    summary: `Found ${proteins.length} UniProtKB protein(s) for organism "${rawOrg}"${args.query ? ` matching "${args.query}"` : ''}.`,
    organism: rawOrg,
    query: fullQuery,
    proteins,
  };
}

export async function getProteinFunctions(
  fetchText: FetchText,
  args: {
    accession: string;
  }
) {
  const accession = normalizeAccession(args.accession);
  const raw = await fetchText(`${API_BASE}/${encodeURIComponent(accession)}.json`, { cacheTtl: 3600 });
  const entry = parseJson<any>(raw);
  const name = extractProteinName(entry);
  const functions = extractCommentTexts(entry, 'FUNCTION');
  const catalyticActivity = extractCommentTexts(entry, 'CATALYTIC ACTIVITY');
  const pathways = extractCommentTexts(entry, 'PATHWAY');
  const subunit = extractCommentTexts(entry, 'SUBUNIT');
  const tissueSpecificity = extractCommentTexts(entry, 'TISSUE SPECIFICITY');
  const subcellularLocations = extractCommentTexts(entry, 'SUBCELLULAR LOCATION');
  const diseases = extractCommentTexts(entry, 'DISEASE');

  const goTerms = Array.isArray(entry.uniProtKBCrossReferences)
    ? entry.uniProtKBCrossReferences
        .filter((x: any) => x.database === 'GO')
        .slice(0, 25)
        .map((x: any) => {
          const termProp = Array.isArray(x.properties) ? x.properties.find((p: any) => p.key === 'GoTerm') : null;
          return { id: String(x.id), term: termProp?.value ? String(termProp.value) : null };
        })
    : [];

  return {
    summary: `${accession} (${name ?? 'Unknown protein'}): ${functions.length} function note(s), ${subcellularLocations.length} location(s), ${diseases.length} disease link(s), ${goTerms.length} GO term(s).`,
    accession,
    protein_name: name,
    organism: entry.organism?.scientificName ? String(entry.organism.scientificName) : null,
    functions,
    catalytic_activity: catalyticActivity,
    pathways,
    subunit,
    tissue_specificity: tissueSpecificity,
    subcellular_locations: subcellularLocations,
    diseases,
    go_terms: goTerms,
  };
}
