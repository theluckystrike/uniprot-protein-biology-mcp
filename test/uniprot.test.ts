import { describe, expect, it } from 'vitest';
import {
  getProteinEntry,
  getProteinFunctions,
  InputError,
  normalizeAccession,
  searchByGene,
  searchByOrganism,
  searchProteins,
} from '../src/core.js';
import worker, { normalizeProtocolVersion } from '../src/worker.js';
import type { FetchText } from '../src/types.js';

const SAMPLE_ENTRY = {
  entryType: 'UniProtKB reviewed (Swiss-Prot)',
  primaryAccession: 'P01308',
  uniProtkbId: 'INS_HUMAN',
  annotationScore: 5.0,
  organism: { scientificName: 'Homo sapiens', taxonId: 9606 },
  proteinDescription: { recommendedName: { fullName: { value: 'Insulin' } } },
  genes: [{ geneName: { value: 'INS' } }],
  sequence: { length: 110, molWeight: 11981, value: 'MALWMRLLPLLALLALWGPDPAAA' },
  keywords: [{ name: 'Hormone' }, { name: 'Secreted' }],
  comments: [
    { commentType: 'FUNCTION', texts: [{ value: 'Insulin decreases blood glucose concentration.' }] },
    { commentType: 'SUBCELLULAR LOCATION', subcellularLocations: [{ location: { value: 'Secreted' } }] },
    { commentType: 'DISEASE', disease: { diseaseId: 'Diabetes mellitus', description: 'Impaired glucose homeostasis.' } },
    { commentType: 'TISSUE SPECIFICITY', texts: [{ value: 'Pancreatic beta cells.' }] },
  ],
  uniProtKBCrossReferences: [
    { database: 'PDB', id: '1A7F' },
    { database: 'GO', id: 'GO:0005179', properties: [{ key: 'GoTerm', value: 'F:hormone activity' }] },
  ],
};

const SAMPLE_SEARCH = JSON.stringify({ results: [SAMPLE_ENTRY] });
const SAMPLE_ENTRY_JSON = JSON.stringify(SAMPLE_ENTRY);

const mockFetch = (body: string, spy?: string[]): FetchText => async (url) => {
  spy?.push(url);
  return body;
};

describe('uniprot-protein-biology-mcp core', () => {
  it('validates UniProt accessions and rejects malformed IDs', () => {
    expect(normalizeAccession('p01308')).toBe('P01308');
    expect(normalizeAccession('Q9Y6K9-2')).toBe('Q9Y6K9-2');
    expect(() => normalizeAccession('bad!')).toThrow(InputError);
  });

  it('searchProteins builds organism and reviewed filters', async () => {
    const urls: string[] = [];
    const res = await searchProteins(mockFetch(SAMPLE_SEARCH, urls), {
      query: 'insulin',
      organism_id: 9606,
      reviewed_only: true,
      limit: 5,
    });
    expect(urls[0]).toContain('organism_id%3A9606');
    expect(urls[0]).toContain('reviewed%3Atrue');
    expect(res.proteins[0].accession).toBe('P01308');
    expect(res.proteins[0].reviewed).toBe(true);
  });

  it('getProteinEntry returns metadata, PDB IDs, and optional sequence', async () => {
    const res = await getProteinEntry(mockFetch(SAMPLE_ENTRY_JSON), {
      accession: 'P01308',
      include_sequence: true,
    });
    expect(res.protein.accession).toBe('P01308');
    expect(res.protein.genes).toEqual(['INS']);
    expect(res.protein.pdb_ids).toEqual(['1A7F']);
    expect(res.protein.sequence).toBe('MALWMRLLPLLALLALWGPDPAAA');
  });

  it('searchByGene filters exact gene symbol and validates input', async () => {
    const urls: string[] = [];
    const res = await searchByGene(mockFetch(SAMPLE_SEARCH, urls), { gene: 'INS', organism_id: 9606 });
    expect(urls[0]).toContain('gene_exact%3AINS');
    expect(urls[0]).toContain('reviewed%3Atrue');
    expect(res.proteins).toHaveLength(1);
    await expect(searchByGene(mockFetch(SAMPLE_SEARCH), { gene: 'bad gene!' })).rejects.toThrow(InputError);
  });

  it('searchByOrganism accepts taxonomy ID or scientific name', async () => {
    const urls: string[] = [];
    await searchByOrganism(mockFetch(SAMPLE_SEARCH, urls), { organism: 9606, query: 'insulin' });
    expect(urls[0]).toContain('organism_id%3A9606');
    await searchByOrganism(mockFetch(SAMPLE_SEARCH, urls), { organism: 'Homo sapiens' });
    expect(urls[1]).toContain('organism_name%3A%22Homo+sapiens%22');
  });

  it('getProteinFunctions extracts functions, locations, diseases, and GO terms', async () => {
    const res = await getProteinFunctions(mockFetch(SAMPLE_ENTRY_JSON), { accession: 'P01308' });
    expect(res.functions).toEqual(['Insulin decreases blood glucose concentration.']);
    expect(res.subcellular_locations).toEqual(['Secreted']);
    expect(res.diseases[0]).toContain('Diabetes mellitus');
    expect(res.go_terms).toEqual([{ id: 'GO:0005179', term: 'F:hormone activity' }]);
  });

  it('rejects out-of-range limit with InputError', async () => {
    await expect(searchProteins(mockFetch(SAMPLE_SEARCH), { query: 'insulin', limit: 99 })).rejects.toThrow(InputError);
  });
});

describe('uniprot-protein-biology-mcp worker', () => {
  it('returns healthy JSON on /health and HTML on /', async () => {
    const health = await worker.fetch(new Request('https://example.test/health'));
    expect(health.status).toBe(200);
    const body = (await health.json()) as { ok: boolean; name: string };
    expect(body.ok).toBe(true);
    expect(body.name).toBe('uniprot-protein-biology-mcp');

    const root = await worker.fetch(new Request('https://example.test/'));
    expect(root.status).toBe(200);
    expect(await root.text()).toContain('uniprot-protein-biology-mcp');
  });

  it('downgrades future protocol header 2026-07-28 to SDK version', () => {
    const req = new Request('https://example.test/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).not.toBe('2026-07-28');
  });

  it('handles initialize and tools/list over Streamable HTTP', async () => {
    const initRes = await worker.fetch(
      new Request('https://example.test/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2026-07-28',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'vitest', version: '1.0' } },
        }),
      })
    );
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as any;
    expect(initJson.result.serverInfo.name).toBe('uniprot-protein-biology-mcp');

    const listRes = await worker.fetch(
      new Request('https://example.test/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as any;
    expect(listJson.result.tools).toHaveLength(5);
    for (const tool of listJson.result.tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.annotations.destructiveHint).toBe(false);
    }
  });

  it('rejects non-POST requests on /mcp with 405', async () => {
    const res = await worker.fetch(new Request('https://example.test/mcp', { method: 'GET' }));
    expect(res.status).toBe(405);
  });
});
