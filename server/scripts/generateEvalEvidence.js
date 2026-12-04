const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

const EVIDENCE_DIR = path.resolve(__dirname, '../eval/evidence');

function makeCrc32Table() {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
}
const CRC_TABLE = makeCrc32Table();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Writes a minimal valid stored-entry ZIP archive containing files [{ name, content }]
 * so mammoth cleanly extracts genuine DOCX OOXML text without external zip dependencies.
 */
function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf-8');
    const dataBuf = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content, 'utf-8');
    const crc = crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8); // compression: 0 (store)
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    localParts.push(localHeader, nameBuf, dataBuf);
    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function createDocxBuffer(text) {
  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '</Types>';

  const rels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';

  const docXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body><w:p><w:r><w:t>${escapeXml(text)}</w:t></w:r></w:p></w:body>` +
    '</w:document>';

  return buildZipBuffer([
    { name: '[Content_Types].xml', content: contentTypes },
    { name: '_rels/.rels', content: rels },
    { name: 'word/document.xml', content: docXml }
  ]);
}

function createPdfBuffer(text) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.fontSize(11).text(text);
    doc.end();
  });
}

const EVAL_EVIDENCE_ITEMS = [
  {
    filename: 'ev_01_react_frontend.txt',
    skill: 'React',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with React (reactjs, react.js, react hooks)',
    content:
      'Implemented a modular React single-page web application using functional components, custom React hooks, React Router navigation, state context providers, and reusable accessible UI cards across mobile and desktop screens for student dashboards and real-time analytics visualizations.'
  },
  {
    filename: 'ev_02_node_express.txt',
    skill: 'Node.js',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Node.js (node, nodejs)',
    content:
      'Engineered an asynchronous Node.js and Express HTTP server handling REST API routes, authentication cookies, request validation middleware, file upload streaming, rate limiting, and concurrent non-blocking database queries under sustained simulated load testing scenarios.'
  },
  {
    filename: 'ev_03_mongodb_schema.md',
    skill: 'MongoDB',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with MongoDB (mongo, nosql, mongoose)',
    content:
      'Designed NoSQL document collections in MongoDB using Mongoose schemas, compound indexes for fast query lookups, schema validation constraints, atomic update operators, and aggregation pipelines to compute student skill analytics across multiple cohorts.'
  },
  {
    filename: 'ev_04_postgres_sql.sql',
    skill: 'PostgreSQL',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with PostgreSQL (postgres, pgsql)',
    content:
      'Authored relational PostgreSQL schemas, normalized foreign key tables, SQL window functions, common table expressions, and b-tree query indexes to optimize analytical reporting throughput across high-volume university course enrollment transactions.'
  },
  {
    filename: 'ev_05_docker_compose.txt',
    skill: 'Docker',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Docker (containerization, dockerfile, docker compose)',
    content:
      'Packaged backend microservices and worker processes into lightweight multi-stage Docker containers with custom Dockerfiles, non-root execution users, healthchecks, and reproducible Docker Compose networks connecting API containers cleanly.'
  },
  {
    filename: 'ev_06_kubernetes_helm.txt',
    skill: 'Kubernetes',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Kubernetes (k8s, helm)',
    content:
      'Configured automated Kubernetes pod deployments, rolling readiness probes, ConfigMaps, cluster services, horizontal pod autoscaling policies, and parameterized Helm chart release manifests across dev and staging cluster namespaces.'
  },
  {
    filename: 'ev_07_python_fastapi.py',
    skill: 'FastAPI',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with FastAPI (fast api)',
    content:
      'Developed asynchronous Python web endpoints using FastAPI and Pydantic schemas for automatic OpenAPI Swagger documentation, strict request payload validation, dependency injection helpers, and sub-millisecond JSON response serialization.'
  },
  {
    filename: 'ev_08_pytorch_dl.txt',
    skill: 'Deep Learning',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Deep Learning (tensorflow, pytorch, neural networks)',
    content:
      'Trained convolutional and transformer neural network architectures in PyTorch with mixed-precision GPU batch scheduling, cosine learning rate schedulers, early stopping regularization, and reproducible evaluation loss checkpoints.'
  },
  {
    filename: 'ev_09_rag_embeddings.md',
    skill: 'RAG',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with RAG (retrieval augmented generation, vector embeddings)',
    content:
      'Implemented a local retrieval augmented generation workflow splitting documents into overlapping word chunks, computing normalized vector embeddings, and ranking cosine similarity matches cleanly against domain queries without calling external paid vector databases.'
  },
  {
    filename: 'ev_10_typescript_nextjs.ts',
    skill: 'TypeScript',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with TypeScript (ts)',
    content:
      'Migrated frontend dashboard state management, server-side rendered Next.js page props, form validators, and shared API response contracts to strict TypeScript interfaces and discriminated generic helper utilities.'
  },
  {
    filename: 'ev_11_tailwind_css.txt',
    skill: 'Tailwind CSS',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Tailwind CSS (tailwind, tailwindcss)',
    content:
      'Styled dark-mode responsive layouts with Tailwind CSS utility classes, custom spacing grids, accessible color contrast tokens, focus ring indicators, and clean mobile breakpoints for dashboard and report screens.'
  },
  {
    filename: 'ev_12_jest_unit_testing.js',
    skill: 'Unit Testing',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Unit Testing (jest, pytest, mocha, junit)',
    content:
      'Wrote automated Jest unit testing suites covering boundary input validators, mocked asynchronous service dependencies, error handling branches, and isolated Express controller functions with consistently high statement coverage.'
  },
  {
    filename: 'ev_13_playwright_e2e.txt',
    skill: 'End-to-End Testing',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with End-to-End Testing (e2e testing, playwright, cypress)',
    content:
      'Built browser end-to-end testing scripts with Playwright verifying authenticated student logins, inline form validation errors, dashboard charts rendering, file upload flows, and resume PDF download responses automatically.'
  },
  {
    filename: 'ev_14_terraform_aws.txt',
    skill: 'Terraform',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Terraform (infrastructure as code, iac)',
    content:
      'Provisioned cloud storage buckets, IAM least-privilege roles, VPC subnets, and EC2 security group rules reproducibly using modular Terraform infrastructure as code templates stored safely in version control.'
  },
  {
    filename: 'ev_15_github_actions_cicd.md',
    skill: 'CI/CD',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with CI/CD (github actions, continuous integration, gitlab ci, jenkins)',
    content:
      'Configured GitHub Actions CI/CD workflows running automated dependency caching, integration test suites, static security checks, and Vite production bundle builds automatically on every incoming pull request.'
  },
  {
    filename: 'ev_16_oauth_jwt_security.txt',
    skill: 'JWT',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with JWT (json web tokens, bearer auth)',
    content:
      'Implemented stateless JWT bearer token authentication with signed short-lived access tokens, HTTP-only SameSite cookies, account deactivation verification checks, and strict role-based middleware guards protecting private API routes.'
  },
  {
    filename: 'ev_17_flutter_mobile.txt',
    skill: 'Flutter',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Flutter (flutter framework)',
    content:
      'Created cross-platform Android and iOS student productivity screens in Flutter using custom Dart widgets, declarative state providers, offline persistence storage, and adaptive theme layouts for multiple device form factors.'
  },
  {
    filename: 'ev_18_graphql_api.txt',
    skill: 'GraphQL',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with GraphQL (apollo graphql)',
    content:
      'Designed typed GraphQL schemas, nested field resolvers, DataLoader batching helpers, and Apollo client queries to avoid over-fetching network payloads across complex course and enrollment dashboard relationships.'
  },
  {
    filename: 'ev_19_redis_cache.txt',
    skill: 'Redis',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Redis (redis cache, in-memory db)',
    content:
      'Added an in-memory Redis cache layer with explicit TTL expiration policies, pub-sub event invalidation keys, and sliding window counters to reduce repeated database reads on high-traffic summary endpoints.'
  },
  {
    filename: 'ev_20_git_version_control.txt',
    skill: 'Git',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Git (version control, git cli)',
    content:
      'Managed structured feature branching strategies, small atomic commits with clear descriptions, interactive staging, pull request code reviews, and conflict-free non-destructive merges across distributed engineering team workflows.'
  },
  {
    filename: 'ev_21_pandas_data.py',
    skill: 'Pandas',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Pandas (pandas dataframe)',
    content:
      'Cleaned noisy CSV survey datasets, imputed missing numeric values, grouped cohort summary aggregations, joined relational lookup tables, and exported clean analysis matrices using Python Pandas DataFrame pipelines.'
  },
  {
    filename: 'ev_22_figma_design.txt',
    skill: 'Figma',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Figma (figma design)',
    content:
      'Designed clickable low-fidelity wireframes, interactive user flow prototypes, auto-layout UI cards, typography scales, and reusable component color libraries inside Figma prior to frontend sprint handoff and accessibility review.'
  },
  // 4 genuine PDF / DOCX files covering extraction formats + semantic descriptions
  {
    filename: 'ev_23_spring_boot_report.pdf',
    format: 'pdf',
    skill: 'Spring Boot',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Spring Boot (spring, springboot)',
    content:
      'Capstone architecture PDF report detailing a scalable Java enterprise backend service powered by Spring Boot dependency injection, JPA Hibernate repositories, DTO mappers, and declarative database transaction management.'
  },
  {
    filename: 'ev_24_devops_monitoring.pdf',
    format: 'pdf',
    skill: 'Grafana',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with Grafana (observability dashboards)',
    content:
      'System observability project PDF report documenting service health metrics paired with Grafana latency, throughput, memory pressure, and alert threshold monitoring dashboards across microservice instances during simulated peak traffic.'
  },
  {
    filename: 'ev_25_owasp_audit.docx',
    format: 'docx',
    skill: 'OWASP Top 10',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with OWASP Top 10 (owasp, web security)',
    content:
      'Comprehensive security review DOCX report covering OWASP Top 10 protections including SQL and NoSQL query sanitization, strict XSS output escaping, CSRF protections, TLS configuration, and brute-force rate limiting.'
  },
  {
    filename: 'ev_26_system_design_notes.docx',
    format: 'docx',
    skill: 'System Design',
    expectedExtractStatus: 'processed',
    retrievalQuery: 'experience with System Design (scalability, load balancing, high availability)',
    content:
      'Detailed engineering design DOCX specification proposing horizontal layer-7 load balancing, database read replicas, asynchronous job queues, graceful circuit breakers, and partitioning strategies for high availability under load.'
  },
  // 4 unclear / empty / corrupt / unsupported edge files
  {
    filename: 'ev_27_too_short.txt',
    skill: null,
    expectedExtractStatus: 'failed',
    content: 'OK done'
  },
  {
    filename: 'ev_28_empty_blank.txt',
    skill: null,
    expectedExtractStatus: 'failed',
    content: '    \n   '
  },
  {
    filename: 'ev_29_corrupt_scan.pdf',
    skill: null,
    expectedExtractStatus: 'failed',
    content: 'CORRUPTED_OR_SCANNED_BINARY_NO_TEXT_STREAM'
  },
  {
    filename: 'ev_30_unsupported_image.png',
    skill: null,
    expectedExtractStatus: 'unsupported',
    binary: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  }
];

async function generate() {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

  const labels = [];
  for (const item of EVAL_EVIDENCE_ITEMS) {
    const outPath = path.join(EVIDENCE_DIR, item.filename);
    if (item.binary) {
      fs.writeFileSync(outPath, Buffer.from(item.binary));
    } else if (item.format === 'pdf') {
      const pdfBuf = await createPdfBuffer(item.content);
      fs.writeFileSync(outPath, pdfBuf);
    } else if (item.format === 'docx') {
      const docxBuf = createDocxBuffer(item.content);
      fs.writeFileSync(outPath, docxBuf);
    } else {
      fs.writeFileSync(outPath, item.content, 'utf-8');
    }

    labels.push({
      filename: item.filename,
      skill: item.skill,
      expectedExtractStatus: item.expectedExtractStatus,
      retrievalQuery: item.retrievalQuery || null
    });
  }

  fs.writeFileSync(path.join(EVIDENCE_DIR, 'labels.json'), JSON.stringify(labels, null, 2), 'utf-8');
  console.log(`[Eval] Generated ${EVAL_EVIDENCE_ITEMS.length} mock evidence files + labels.json in server/eval/evidence/.`);
}

if (require.main === module) {
  generate().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { generate };
