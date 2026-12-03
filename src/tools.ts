// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  getProteinEntry,
  getProteinFunctions,
  InputError,
  REPO,
  searchByGene,
  searchByOrganism,
  searchProteins,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'uniprot-protein-biology',
  metaDescription:
    'Search UniProtKB protein records, fetch entries by accession, query by gene or organism, and inspect biological functions over MCP.',
  intro:
    'Live UniProtKB protein search, curated Swiss-Prot entry lookup, gene and organism queries, and functional annotations via the UniProt REST API.',
};

export const TOOL_INFO = [
  {
    name: 'search_proteins',
    blurb: 'Search UniProtKB proteins by keyword or query syntax with optional organism taxonomy ID and Swiss-Prot reviewed filter.',
  },
  {
    name: 'get_protein_entry',
    blurb: 'Fetch a full UniProtKB protein record by accession including genes, mass, locations, diseases, PDB links, and optional sequence.',
  },
  {
    name: 'search_by_gene',
    blurb: 'Look up curated proteins by exact gene symbol such as TP53, INS, BRCA1, or EGFR.',
  },
  {
    name: 'search_by_organism',
    blurb: 'Search proteins for a specific organism by scientific name or NCBI taxonomy ID (e.g. 9606 for Homo sapiens).',
  },
  {
    name: 'get_protein_functions',
    blurb: 'Extract biological functions, catalytic activity, pathways, tissue specificity, disease links, and Gene Ontology (GO) terms.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream UniProt API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'search_proteins',
    {
      title: 'Search UniProtKB proteins',
      description:
        'Search UniProtKB protein entries by keyword or UniProt query syntax, with optional NCBI taxonomy ID and reviewed Swiss-Prot filtering.',
      inputSchema: {
        query: z.string().min(1).describe('Protein name, keyword, or UniProt query (e.g. "insulin", "kinase", "ec:2.7.11.1").'),
        organism_id: z.number().int().positive().optional().describe('Optional NCBI taxonomy ID (e.g. 9606 for Homo sapiens, 10090 for mouse).'),
        reviewed_only: z.boolean().optional().describe('Restrict results to manually reviewed Swiss-Prot entries. Default false.'),
        limit: z.number().int().min(1).max(50).optional().describe('Number of protein records to return (1-50). Default 10.'),
      },
      annotations: { title: 'Search UniProtKB proteins', ...RO },
    },
    wrap((a: any) => searchProteins(fetchText, a))
  );

  server.registerTool(
    'get_protein_entry',
    {
      title: 'Get UniProtKB protein entry',
      description:
        'Fetch full protein metadata for a UniProtKB accession including protein name, gene symbols, organism, sequence length, mass, diseases, PDB IDs, and optional amino acid sequence.',
      inputSchema: {
        accession: z.string().min(6).describe('UniProtKB accession (e.g. "P01308" for human insulin, "P04637" for human p53).'),
        include_sequence: z.boolean().optional().describe('Include the full amino acid sequence in the response. Default false.'),
      },
      annotations: { title: 'Get UniProtKB protein entry', ...RO },
    },
    wrap((a: any) => getProteinEntry(fetchText, a))
  );

  server.registerTool(
    'search_by_gene',
    {
      title: 'Search UniProtKB by gene symbol',
      description:
        'Find UniProtKB protein entries matching an exact gene symbol, defaulting to manually reviewed Swiss-Prot entries.',
      inputSchema: {
        gene: z.string().min(1).describe('Exact gene symbol (e.g. "TP53", "INS", "BRCA1", "EGFR").'),
        organism_id: z.number().int().positive().optional().describe('Optional NCBI taxonomy ID (e.g. 9606 for human).'),
        reviewed_only: z.boolean().optional().describe('Restrict to reviewed Swiss-Prot entries. Default true.'),
        limit: z.number().int().min(1).max(50).optional().describe('Number of entries to return (1-50). Default 10.'),
      },
      annotations: { title: 'Search UniProtKB by gene symbol', ...RO },
    },
    wrap((a: any) => searchByGene(fetchText, a))
  );

  server.registerTool(
    'search_by_organism',
    {
      title: 'Search UniProtKB by organism',
      description:
        'Search UniProtKB proteins for a specific organism identified by scientific name or NCBI taxonomy ID.',
      inputSchema: {
        organism: z.union([z.string().min(2), z.number().int().positive()]).describe('Organism name (e.g. "Homo sapiens") or NCBI taxonomy ID (e.g. 9606).'),
        query: z.string().optional().describe('Optional keyword filter (e.g. "receptor", "hemoglobin").'),
        reviewed_only: z.boolean().optional().describe('Restrict to reviewed Swiss-Prot entries. Default true.'),
        limit: z.number().int().min(1).max(50).optional().describe('Number of entries to return (1-50). Default 10.'),
      },
      annotations: { title: 'Search UniProtKB by organism', ...RO },
    },
    wrap((a: any) => searchByOrganism(fetchText, a))
  );

  server.registerTool(
    'get_protein_functions',
    {
      title: 'Get UniProtKB protein functions',
      description:
        'Extract curated biological functions, catalytic activity, pathways, subunit interactions, tissue specificity, subcellular locations, disease associations, and GO terms for a UniProt accession.',
      inputSchema: {
        accession: z.string().min(6).describe('UniProtKB accession (e.g. "P01308", "P04637").'),
      },
      annotations: { title: 'Get UniProtKB protein functions', ...RO },
    },
    wrap((a: any) => getProteinFunctions(fetchText, a))
  );

  return server;
}
