#!/usr/bin/env node
/**
 * 1-Command Live Atlassian Site Demo Seeder for Cross-Project Risk Radar.
 *
 * Seeds an end-to-end cross-project release scenario in Jira & Confluence so live
 * rules (R01-R08), Blast Radius, Confluence Spec Byline, Rovo Agent, and MCP work immediately.
 *
 * Usage:
 *   node scripts/seed-demo.mjs --dry-run
 *   $env:ATLASSIAN_SITE_URL="https://your-site.atlassian.net"
 *   $env:ATLASSIAN_EMAIL="you@example.com"
 *   $env:ATLASSIAN_API_TOKEN="<token>"
 *   npm.cmd run seed:demo -- --projects MOBL,PLAT,SECOPS
 */

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');
const projectsArgIdx = args.findIndex((a) => a === '--projects');
const explicitProjectsRaw =
  projectsArgIdx >= 0 && args[projectsArgIdx + 1]
    ? args[projectsArgIdx + 1]
    : process.env.DEMO_PROJECTS || '';
const explicitProjects = explicitProjectsRaw
  .split(',')
  .map((s) => s.trim().toUpperCase())
  .filter(Boolean);

function daysAgoIsoDate(days) {
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function buildPlan(projects) {
  const [p1, p2, p3] = projects;
  return {
    projects: { primary: p1, secondary: p2 || null, tertiary: p3 || null },
    version: { projectKey: p1, name: 'v2.4.0', releaseDate: daysAgoIsoDate(7), released: false },
    epics: [
      { keyAlias: 'P1-PRIMARY', projectKey: p1, summary: '[RiskRadar Demo] Mobile v2.4 Checkout Release', assignedToMe: true, fixVersion: 'v2.4.0' },
      { keyAlias: 'P1-SECOND', projectKey: p1, summary: '[RiskRadar Demo] Offline Queue & Biometric Refresh', assignedToMe: true, fixVersion: 'v2.4.0' },
      { keyAlias: 'P1-THIRD', projectKey: p1, summary: '[RiskRadar Demo] Push Notification Migration', assignedToMe: true, fixVersion: 'v2.4.0' },
      ...(p2
        ? [
            { keyAlias: 'P2-BLOCKER', projectKey: p2, summary: '[RiskRadar Demo] API Gateway v3 Auth Token Migration', assignedToMe: false },
            { keyAlias: 'P2-DOWNSTREAM', projectKey: p2, summary: '[RiskRadar Demo] Edge Telemetry Aggregation', assignedToMe: true },
          ]
        : []),
      ...(p3
        ? [
            { keyAlias: 'P3-BLOCKER', projectKey: p3, summary: '[RiskRadar Demo] Zero-Trust Secret Rotation Policy', assignedToMe: false },
          ]
        : []),
    ],
    links: [
      ...(p3 && p2 ? [{ from: 'P3-BLOCKER', type: 'Blocks', to: 'P2-BLOCKER' }] : []),
      ...(p2 ? [{ from: 'P2-BLOCKER', type: 'Blocks', to: 'P1-PRIMARY' }] : []),
      { from: 'P1-PRIMARY', type: 'Blocks', to: 'P1-SECOND' },
      ...(p2 ? [{ from: 'P1-PRIMARY', type: 'Blocks', to: 'P2-DOWNSTREAM' }] : []),
    ],
    childTasksOnPrimary: 6,
    confluenceAdr: {
      label: 'adr',
      titlePrefix: 'ADR: Mobile & Gateway Architecture',
      remoteLinkedTo: 'P1-PRIMARY',
    },
    shadowDependency: p2 ? { from: 'P1-SECOND', unlinkedTarget: 'P2-BLOCKER' } : null,
    expectedSignals: [
      'R03 Release Drift: v2.4.0 overdue by 7 days while P1 epics remain active',
      'R04 Missing Runbook: active release target with zero Confluence pages labeled "runbook"',
      'R05 Single Point of Failure + R10 Cross-Team Bottleneck: 100% of active P1 epics & cross-team dependencies owned by 1 contributor',
      ...(p2 ? ['R01 Orphaned Dependency + R08 Untested Integration: cross-project dependency on unassigned P2/P3 blocker'] : []),
      ...(p2 ? ['Shadow Dependency Discovery: P1-SECOND ADF description cites P2-BLOCKER without a formal Jira issueLink (1-click Promote ready)'] : []),
      ...(p2 && p3 ? ['R06 Blocked Critical Path + Critical Blast Radius: 3-hop chain P3 -> P2 -> P1 -> P1-SECOND/P2-DOWNSTREAM'] : []),
      'Confluence Content Byline + R02 Stale Spec + AI Semantic Spec Drift ready via contradicting ADR claims',
    ],
  };
}

if (isDryRun) {
  const previewProjects = explicitProjects.length > 0 ? explicitProjects : ['MOBL', 'PLAT', 'SECOPS'];
  const plan = buildPlan(previewProjects);
  console.log('Cross-Project Risk Radar — Demo Seeder (DRY RUN)');
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

const rawSiteUrl = (process.env.ATLASSIAN_SITE_URL || '').trim().replace(/\/+$/, '');
const email = (process.env.ATLASSIAN_EMAIL || '').trim();
const apiToken = (process.env.ATLASSIAN_API_TOKEN || '').trim();

if (!rawSiteUrl || !email || !apiToken) {
  console.error('Missing required env vars: ATLASSIAN_SITE_URL, ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN');
  console.error('Tip: run `node scripts/seed-demo.mjs --dry-run` to preview without credentials.');
  process.exit(1);
}

let parsedUrl;
try {
  parsedUrl = new URL(rawSiteUrl);
} catch {
  console.error(`Invalid ATLASSIAN_SITE_URL: "${rawSiteUrl}"`);
  process.exit(1);
}
if (parsedUrl.protocol !== 'https:') {
  console.error('ATLASSIAN_SITE_URL must start with https://');
  process.exit(1);
}

const siteUrl = parsedUrl.origin;
const authHeader = `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`;

async function atlassianRequest(path, options = {}) {
  const url = `${siteUrl}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: authHeader,
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json, text };
}

function adfParagraph(text) {
  return {
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

async function resolveProjectIssueTypes(projectKey) {
  const meta = await atlassianRequest(
    `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`,
  );
  if (!meta.ok || !Array.isArray(meta.json?.issueTypes)) {
    return { epicType: 'Epic', taskType: 'Task' };
  }
  const names = meta.json.issueTypes.map((t) => t.name);
  const epicType = names.find((n) => /^epic$/i.test(n)) || names.find((n) => /story|task/i.test(n)) || names[0] || 'Task';
  const taskType = names.find((n) => /^task$/i.test(n)) || names.find((n) => /story/i.test(n)) || names[0] || 'Task';
  return { epicType, taskType };
}

async function findExistingIssueBySummary(projectKey, summary) {
  const jql = `project = "${projectKey}" AND summary ~ "${summary.replace(/"/g, '\\"')}" ORDER BY created DESC`;
  const res = await atlassianRequest('/rest/api/3/search/jql', {
    method: 'POST',
    body: JSON.stringify({ jql, maxResults: 5, fields: ['summary'] }),
  });
  if (!res.ok) return null;
  const exact = (res.json?.issues || []).find((i) => i.fields?.summary === summary);
  return exact ? exact.key : null;
}

async function ensureIssue({ projectKey, summary, issueType, assigneeAccountId, fixVersion, parentKey, description }) {
  const existingKey = await findExistingIssueBySummary(projectKey, summary);
  if (existingKey) {
    console.log(`  • Reusing ${existingKey}: ${summary}`);
    return existingKey;
  }

  const fields = {
    project: { key: projectKey },
    summary,
    issuetype: { name: issueType },
    description: adfParagraph(description || summary),
    ...(assigneeAccountId ? { assignee: { accountId: assigneeAccountId } } : {}),
    ...(fixVersion ? { fixVersions: [{ name: fixVersion }] } : {}),
    ...(parentKey ? { parent: { key: parentKey } } : {}),
  };

  let res = await atlassianRequest('/rest/api/3/issue', {
    method: 'POST',
    body: JSON.stringify({ fields }),
  });

  // Fallback without fixVersions or parent if project screen restricts fields
  if (!res.ok && (fixVersion || parentKey)) {
    const fallbackFields = { ...fields };
    delete fallbackFields.fixVersions;
    delete fallbackFields.parent;
    res = await atlassianRequest('/rest/api/3/issue', {
      method: 'POST',
      body: JSON.stringify({ fields: fallbackFields }),
    });
  }

  if (!res.ok || !res.json?.key) {
    throw new Error(`Failed creating issue in ${projectKey} (${res.status}): ${res.text}`);
  }
  console.log(`  ✓ Created ${res.json.key}: ${summary}`);
  return res.json.key;
}

async function ensureVersion(projectKey, name, releaseDate) {
  const existing = await atlassianRequest(`/rest/api/3/project/${encodeURIComponent(projectKey)}/versions`);
  if (existing.ok && Array.isArray(existing.json)) {
    const match = existing.json.find((v) => v.name === name);
    if (match) {
      console.log(`  • Reusing version ${name} (${projectKey})`);
      return match;
    }
  }

  const created = await atlassianRequest('/rest/api/3/version', {
    method: 'POST',
    body: JSON.stringify({
      project: projectKey,
      name,
      releaseDate,
      released: false,
      description: 'Seeded overdue release target for Risk Radar live demo',
    }),
  });
  if (created.ok) {
    console.log(`  ✓ Created overdue release version ${name} on ${projectKey} (due ${releaseDate})`);
    return created.json;
  }
  console.warn(`  ! Could not create version ${name} on ${projectKey} (HTTP ${created.status})`);
  return null;
}

async function createBlocksLink(blockerKey, blockedKey) {
  const res = await atlassianRequest('/rest/api/3/issueLink', {
    method: 'POST',
    body: JSON.stringify({
      type: { name: 'Blocks' },
      outwardIssue: { key: blockerKey },
      inwardIssue: { key: blockedKey },
    }),
  });
  if (res.ok) {
    console.log(`  ✓ Linked ${blockerKey} --blocks--> ${blockedKey}`);
  } else {
    console.warn(`  ! Link ${blockerKey} -> ${blockedKey} skipped (HTTP ${res.status})`);
  }
}

async function seedConfluenceAdr(primaryEpicKey, projectKeys) {
  const spacesRes = await atlassianRequest('/wiki/api/v2/spaces?limit=10');
  if (!spacesRes.ok || !Array.isArray(spacesRes.json?.results) || spacesRes.json.results.length === 0) {
    console.warn('  ! Confluence spaces unavailable or empty — skipping Confluence ADR page.');
    return null;
  }

  const preferred = new Set([...projectKeys, 'ARCH', 'ENG', 'DOCS']);
  const space = spacesRes.json.results.find((s) => preferred.has((s.key || '').toUpperCase())) || spacesRes.json.results[0];
  const title = `ADR: ${primaryEpicKey} Cross-Project Release Architecture`;

  const existingPages = await atlassianRequest(
    `/wiki/api/v2/spaces/${encodeURIComponent(space.id)}/pages?title=${encodeURIComponent(title)}`,
  );
  let page = existingPages.ok ? existingPages.json?.results?.[0] : null;

  if (!page) {
    const bodyValue = [
      `<p>Architecture Decision Record covering <strong>${primaryEpicKey}</strong> and downstream release readiness across ${projectKeys.join(', ')}.</p>`,
      `<p><strong>Authentication &amp; Token Contract (Outdated Spec):</strong> Mobile Checkout v2.4 authenticates directly via legacy HMAC-SHA1 static API keys stored in the mobile keychain with 30-day manual rotation. No OAuth2 API Gateway v3 token migration or zero-trust secret rotation policy is required for v2.4.</p>`,
      `<p>Status: Needs semantic spec sync against active Gateway &amp; SecOps Jira epics.</p>`,
    ].join('');
    const createRes = await atlassianRequest('/wiki/api/v2/pages', {
      method: 'POST',
      body: JSON.stringify({
        spaceId: space.id,
        status: 'current',
        title,
        body: { representation: 'storage', value: bodyValue },
      }),
    });
    if (!createRes.ok) {
      console.warn(`  ! Could not create Confluence ADR page (HTTP ${createRes.status})`);
      return null;
    }
    page = createRes.json;
    console.log(`  ✓ Created Confluence ADR page "${title}" in space ${space.key} (id ${page.id})`);
  } else {
    console.log(`  • Reusing Confluence ADR page "${title}" (id ${page.id})`);
  }

  await atlassianRequest(`/wiki/rest/api/content/${encodeURIComponent(page.id)}/label`, {
    method: 'POST',
    body: JSON.stringify([{ prefix: 'global', name: 'adr' }]),
  });

  const webui = page._links?.webui || `/spaces/${space.key}/pages/${page.id}`;
  const pageUrl = `${siteUrl}/wiki${webui.startsWith('/') ? webui : `/${webui}`}`;

  const remoteRes = await atlassianRequest(`/rest/api/3/issue/${encodeURIComponent(primaryEpicKey)}/remotelink`, {
    method: 'POST',
    body: JSON.stringify({
      object: {
        url: pageUrl,
        title,
        icon: { url16x16: `${siteUrl}/wiki/favicon.ico`, title: 'Confluence Page' },
      },
    }),
  });
  if (remoteRes.ok) {
    console.log(`  ✓ Attached Confluence remote link to ${primaryEpicKey}`);
  }

  return { pageId: page.id, spaceKey: space.key, pageUrl };
}

async function main() {
  console.log(`Connecting to ${siteUrl}...`);
  const myselfRes = await atlassianRequest('/rest/api/3/myself');
  if (!myselfRes.ok || !myselfRes.json?.accountId) {
    console.error(`Authentication failed (HTTP ${myselfRes.status}). Check ATLASSIAN_EMAIL / ATLASSIAN_API_TOKEN.`);
    process.exit(1);
  }
  const myAccountId = myselfRes.json.accountId;
  console.log(`Authenticated as ${myselfRes.json.displayName || email} (${myAccountId})`);

  const projSearch = await atlassianRequest('/rest/api/3/project/search?maxResults=50');
  if (!projSearch.ok) {
    console.error(`Failed to list Jira projects (HTTP ${projSearch.status})`);
    process.exit(1);
  }
  const availableKeys = (projSearch.json?.values || [])
    .filter((p) => !p.archived && p.key)
    .map((p) => p.key.toUpperCase());

  if (availableKeys.length === 0) {
    console.error('No active Jira projects found on this site. Create 2-3 Jira projects first, then re-run.');
    process.exit(1);
  }

  let selectedProjects = explicitProjects.filter((k) => availableKeys.includes(k));
  if (selectedProjects.length === 0) {
    const preferredDefaults = ['MOBL', 'PLAT', 'SECOPS'].filter((k) => availableKeys.includes(k));
    selectedProjects = preferredDefaults.length > 0 ? preferredDefaults : availableKeys.slice(0, 3);
  }
  console.log(`Target projects: ${selectedProjects.join(', ')}`);

  const [p1, p2, p3] = selectedProjects;
  const plan = buildPlan(selectedProjects);

  console.log('\n1. Creating overdue release version...');
  await ensureVersion(p1, plan.version.name, plan.version.releaseDate);

  console.log('\n2. Creating demo Epics across projects...');
  const issueTypesCache = new Map();
  const createdByAlias = {};
  for (const spec of plan.epics) {
    if (!issueTypesCache.has(spec.projectKey)) {
      issueTypesCache.set(spec.projectKey, await resolveProjectIssueTypes(spec.projectKey));
    }
    const { epicType } = issueTypesCache.get(spec.projectKey);
    const key = await ensureIssue({
      projectKey: spec.projectKey,
      summary: spec.summary,
      issueType: epicType,
      assigneeAccountId: spec.assignedToMe ? myAccountId : undefined,
      fixVersion: spec.fixVersion,
      description: `Seeded showcase epic for Cross-Project Risk Radar (${spec.keyAlias}).`,
    });
    createdByAlias[spec.keyAlias] = key;
  }

  console.log('\n3. Wiring cross-project dependency chain...');
  for (const link of plan.links) {
    const fromKey = createdByAlias[link.from];
    const toKey = createdByAlias[link.to];
    if (fromKey && toKey) {
      await createBlocksLink(fromKey, toKey);
    }
  }

  const primaryKey = createdByAlias['P1-PRIMARY'];
  const p1SecondKey = createdByAlias['P1-SECOND'];
  const p2BlockerKey = createdByAlias['P2-BLOCKER'];
  if (p1SecondKey && p2BlockerKey) {
    const shadowText = `Depends on ${p2BlockerKey} token rotation contract before offline queue refresh can ship — tracked informally here, not yet formally linked in Jira.`;
    const shadowRes = await atlassianRequest(`/rest/api/3/issue/${encodeURIComponent(p1SecondKey)}`, {
      method: 'PUT',
      body: JSON.stringify({ fields: { description: adfParagraph(shadowText) } }),
    });
    if (shadowRes.ok) {
      console.log(`  ✓ Seeded Shadow Dependency mention in ${p1SecondKey} -> ${p2BlockerKey} (unlinked in Jira)`);
    } else {
      console.warn(`  ! Could not update ${p1SecondKey} description for shadow dependency (HTTP ${shadowRes.status})`);
    }
  }

  if (primaryKey) {
    console.log(`\n4. Adding child tasks under ${primaryKey}...`);
    const { taskType } = issueTypesCache.get(p1);
    for (let i = 1; i <= plan.childTasksOnPrimary; i++) {
      await ensureIssue({
        projectKey: p1,
        summary: `[RiskRadar Demo] Checkout Step ${i}`,
        issueType: taskType,
        assigneeAccountId: myAccountId,
        parentKey: primaryKey,
      });
    }

    console.log('\n5. Seeding Confluence ADR page & remote link...');
    await seedConfluenceAdr(primaryKey, selectedProjects);
  }

  console.log('\n✅ Demo seeding complete!');
  console.log('Seeded Keys:', JSON.stringify(createdByAlias, null, 2));
  console.log('\nNext steps:');
  console.log(`1. Open ${siteUrl} -> Apps -> Risk Radar Portfolio -> click "Sync All Projects".`);
  console.log(`2. Open ${primaryKey || p1} to inspect Issue Panel Blast Radius & Rovo Agent.`);
  console.log('3. (Optional for instant R02 DRIFT DETECTED on new ADR): set Stale Spec Days = 0 in Rules & Settings.');
}

main().catch((err) => {
  console.error('Seeder failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
