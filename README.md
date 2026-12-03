# uniprot-protein-biology-mcp

Search UniProtKB protein entries, retrieve curated Swiss-Prot records by accession, query by exact gene symbol or organism taxonomy ID, and inspect biological functions over Model Context Protocol (MCP). Proteomics groups, biotech R&D teams, and target-discovery pipelines can query more than 250 million protein records with zero API keys and zero sign-up. It works out of the box.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://uniprot-protein-biology-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `search_proteins` | Search UniProtKB proteins by keyword or query syntax with optional organism ID and Swiss-Prot reviewed filter |
| `get_protein_entry` | Fetch a full protein record by UniProt accession including genes, mass, diseases, PDB IDs, and optional sequence |
| `search_by_gene` | Look up curated UniProtKB proteins by exact gene symbol such as `TP53`, `INS`, `BRCA1`, or `EGFR` |
| `search_by_organism` | Search proteins for a target organism by scientific name or NCBI taxonomy ID such as `9606` |
| `get_protein_functions` | Extract biological functions, catalytic activity, pathways, tissue specificity, disease links, and GO terms |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "uniprot-protein-biology": {
      "url": "https://uniprot-protein-biology-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run the server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream request hits `rest.uniprot.org/uniprotkb` with a clear `User-Agent` header and automatic retry on transient network or 5xx errors. Cloudflare edge caching applies only to HTTP 2xx responses, so upstream faults don't stick in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` cleanly down to the SDK version.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.uniprot-protein-biology-mcp) with hosted commercial servers and priority endpoints.
