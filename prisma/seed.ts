import { PrismaClient } from "@prisma/client";
import { recordAuditLog } from "../lib/services/audit";

const prisma = new PrismaClient();

function daysAgo(days: number, hour = 10): Date {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, 15, 0, 0);
  return d;
}

async function main() {
  console.log("Resetting existing WebIntentOS data...");
  await prisma.auditLog.deleteMany();
  await prisma.report.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.order.deleteMany();
  await prisma.product.deleteMany();
  await prisma.user.deleteMany();

  console.log("Seeding users...");
  const users = await Promise.all([
    prisma.user.create({
      data: {
        id: "usr_viewer",
        name: "Maya Lin",
        email: "maya.lin@webintentos.io",
        role: "viewer",
        department: "Operations",
      },
    }),
    prisma.user.create({
      data: {
        id: "usr_analyst",
        name: "Alex Rivera",
        email: "alex.rivera@webintentos.io",
        role: "analyst",
        department: "Finance & BI",
      },
    }),
    prisma.user.create({
      data: {
        id: "usr_admin",
        name: "Jordan Vance",
        email: "jordan.vance@webintentos.io",
        role: "admin",
        department: "Platform Engineering",
      },
    }),
    prisma.user.create({
      data: {
        id: "usr_elena",
        name: "Elena Rostova",
        email: "elena@apexcloud.com",
        role: "viewer",
        department: "Enterprise Accounts",
      },
    }),
    prisma.user.create({
      data: {
        id: "usr_marcus",
        name: "Marcus Chen",
        email: "marcus@finscale.co",
        role: "analyst",
        department: "Revenue Ops",
      },
    }),
  ]);

  console.log("Seeding 20 products...");
  const productSeeds = [
    {
      sku: "PRD-101",
      name: "IntentCore Edge Gateway X1",
      category: "Hardware",
      price: 1299.0,
      rating: 4.8,
      stock: 42,
      status: "active",
      tier: "enterprise",
      warrantyMonths: 36,
      description: "High-throughput edge inference appliance with dual 25GbE uplinks.",
      specs: { throughput: "40 Gbps", latency: "0.8 ms", sla: "99.99%", support: "24/7 Dedicated", deployment: "On-Prem / Rack" },
    },
    {
      sku: "PRD-102",
      name: "IntentCore Edge Mini S2",
      category: "Hardware",
      price: 549.0,
      rating: 4.5,
      stock: 85,
      status: "active",
      tier: "standard",
      warrantyMonths: 24,
      description: "Compact branch gateway for retail and distributed offices.",
      specs: { throughput: "10 Gbps", latency: "1.4 ms", sla: "99.95%", support: "Business Hours", deployment: "Desktop / Wall" },
    },
    {
      sku: "PRD-103",
      name: "NeuralSwitch Pro 48P",
      category: "Hardware",
      price: 2199.0,
      rating: 4.9,
      stock: 14,
      status: "active",
      tier: "enterprise",
      warrantyMonths: 60,
      description: "Managed Layer-3 PoE++ fabric switch with hardware telemetry.",
      specs: { throughput: "176 Gbps", latency: "0.3 ms", sla: "99.999%", support: "24/7 Dedicated", deployment: "1U Rack" },
    },
    {
      sku: "PRD-104",
      name: "QuantumVault HSM Module",
      category: "Hardware",
      price: 3499.0,
      rating: 4.7,
      stock: 7,
      status: "low_stock",
      tier: "enterprise",
      warrantyMonths: 60,
      description: "FIPS 140-3 Level 3 hardware security module for key custody.",
      specs: { throughput: "15k ops/sec", latency: "0.5 ms", sla: "99.999%", support: "24/7 Priority", deployment: "PCIe / Network" },
    },
    {
      sku: "PRD-105",
      name: "PulseSensor Hub v3",
      category: "Hardware",
      price: 299.0,
      rating: 4.2,
      stock: 120,
      status: "active",
      tier: "starter",
      warrantyMonths: 12,
      description: "Environmental and rack power telemetry collector.",
      specs: { throughput: "1 Gbps", latency: "4.0 ms", sla: "99.5%", support: "Email & Portal", deployment: "DIN Rail" },
    },
    {
      sku: "PRD-106",
      name: "CloudMesh Compute Cluster",
      category: "Cloud",
      price: 899.0,
      rating: 4.7,
      stock: 999,
      status: "active",
      tier: "enterprise",
      warrantyMonths: 12,
      description: "Auto-scaling multi-region Kubernetes control plane subscription.",
      specs: { throughput: "100k req/s", latency: "12 ms", sla: "99.99%", support: "24/7 Dedicated", deployment: "Multi-Region SaaS" },
    },
    {
      sku: "PRD-107",
      name: "CloudMesh Serverless Lite",
      category: "Cloud",
      price: 199.0,
      rating: 4.4,
      stock: 999,
      status: "active",
      tier: "starter",
      warrantyMonths: 12,
      description: "Event-driven function runtime with zero cold-start pooling.",
      specs: { throughput: "10k req/s", latency: "18 ms", sla: "99.9%", support: "Community & Ticket", deployment: "Managed Cloud" },
    },
    {
      sku: "PRD-108",
      name: "VectorStore Managed DB",
      category: "Cloud",
      price: 649.0,
      rating: 4.8,
      stock: 999,
      status: "active",
      tier: "standard",
      warrantyMonths: 24,
      description: "Hybrid HNSW vector + relational SQL storage cluster.",
      specs: { throughput: "25k qps", latency: "6 ms", sla: "99.95%", support: "24/7 Slack", deployment: "Dedicated VPC" },
    },
    {
      sku: "PRD-109",
      name: "StreamPipe Kafka Grid",
      category: "Cloud",
      price: 1150.0,
      rating: 4.6,
      stock: 999,
      status: "active",
      tier: "enterprise",
      warrantyMonths: 24,
      description: "Low-latency event streaming backbone with schema registry.",
      specs: { throughput: "500 MB/s", latency: "5 ms", sla: "99.99%", support: "24/7 Dedicated", deployment: "Private Cloud" },
    },
    {
      sku: "PRD-110",
      name: "EdgeCDN Global Accelerator",
      category: "Cloud",
      price: 399.0,
      rating: 4.5,
      stock: 999,
      status: "active",
      tier: "standard",
      warrantyMonths: 12,
      description: "Anycast edge routing and programmable WASM workers across 180 PoPs.",
      specs: { throughput: "2 Tbps", latency: "9 ms", sla: "99.99%", support: "Business Hours", deployment: "Global Edge" },
    },
    {
      sku: "PRD-111",
      name: "ZeroTrust Sentinel IAM",
      category: "Security",
      price: 799.0,
      rating: 4.9,
      stock: 500,
      status: "active",
      tier: "enterprise",
      warrantyMonths: 36,
      description: "Policy-as-code identity broker with hardware passkey enforcement.",
      specs: { throughput: "50k auth/s", latency: "4 ms", sla: "99.99%", support: "24/7 SOC", deployment: "Hybrid Cloud" },
    },
    {
      sku: "PRD-112",
      name: "Aegis WAF & Bot Shield",
      category: "Security",
      price: 499.0,
      rating: 4.6,
      stock: 500,
      status: "active",
      tier: "standard",
      warrantyMonths: 24,
      description: "Inline L7 application firewall with behavioral anomaly scoring.",
      specs: { throughput: "100 Gbps", latency: "1.9 ms", sla: "99.95%", support: "24/7 Ticket", deployment: "Edge Proxy" },
    },
    {
      sku: "PRD-113",
      name: "AuditVault Immutable SIEM",
      category: "Security",
      price: 1450.0,
      rating: 4.7,
      stock: 250,
      status: "active",
      tier: "enterprise",
      warrantyMonths: 36,
      description: "Cryptographically signed compliance log archive with 7-year retention.",
      specs: { throughput: "1 TB/day", latency: "25 ms", sla: "99.99%", support: "24/7 Dedicated", deployment: "VPC / On-Prem" },
    },
    {
      sku: "PRD-114",
      name: "SecretSync KMS Pro",
      category: "Security",
      price: 329.0,
      rating: 4.5,
      stock: 500,
      status: "active",
      tier: "standard",
      warrantyMonths: 12,
      description: "Dynamic secret rotation and short-lived database credential issuer.",
      specs: { throughput: "20k leases/s", latency: "3 ms", sla: "99.95%", support: "Business Hours", deployment: "SaaS / Self-Host" },
    },
    {
      sku: "PRD-115",
      name: "Legacy Firewall Appliance F1",
      category: "Security",
      price: 449.0,
      rating: 3.8,
      stock: 3,
      status: "discontinued",
      tier: "starter",
      warrantyMonths: 6,
      description: "First-generation perimeter appliance (end-of-sale maintenance only).",
      specs: { throughput: "2 Gbps", latency: "3.5 ms", sla: "99.0%", support: "Legacy Email", deployment: "1U Rack" },
    },
    {
      sku: "PRD-116",
      name: "MetricPulse BI Suite",
      category: "Analytics",
      price: 699.0,
      rating: 4.7,
      stock: 999,
      status: "active",
      tier: "standard",
      warrantyMonths: 24,
      description: "Real-time revenue, cohort, and payment conversion analytics workbench.",
      specs: { throughput: "1B rows/q", latency: "140 ms", sla: "99.95%", support: "24/7 Chat", deployment: "Cloud SaaS" },
    },
    {
      sku: "PRD-117",
      name: "ForecastAI Revenue Engine",
      category: "Analytics",
      price: 1599.0,
      rating: 4.9,
      stock: 999,
      status: "active",
      tier: "enterprise",
      warrantyMonths: 36,
      description: "Predictive churn, margin, and cash-flow modeling engine.",
      specs: { throughput: "10M models/hr", latency: "95 ms", sla: "99.99%", support: "Dedicated TAM", deployment: "Managed VPC" },
    },
    {
      sku: "PRD-118",
      name: "ClickTrace Funnel Explorer",
      category: "Analytics",
      price: 249.0,
      rating: 4.3,
      stock: 999,
      status: "active",
      tier: "starter",
      warrantyMonths: 12,
      description: "Self-serve event funnel and session replay instrumentation.",
      specs: { throughput: "50M events/mo", latency: "180 ms", sla: "99.9%", support: "Email", deployment: "Cloud SaaS" },
    },
    {
      sku: "PRD-119",
      name: "LedgerSync FinOps Connector",
      category: "Analytics",
      price: 549.0,
      rating: 4.6,
      stock: 999,
      status: "active",
      tier: "standard",
      warrantyMonths: 24,
      description: "Automated payment gateway reconciliation and GL export pipelines.",
      specs: { throughput: "200k tx/hr", latency: "45 ms", sla: "99.95%", support: "Business Hours", deployment: "Cloud SaaS" },
    },
    {
      sku: "PRD-120",
      name: "DataLakehouse Query Engine",
      category: "Analytics",
      price: 1899.0,
      rating: 4.8,
      stock: 11,
      status: "low_stock",
      tier: "enterprise",
      warrantyMonths: 36,
      description: "Distributed Apache Iceberg SQL engine with zero-copy federation.",
      specs: { throughput: "10 TB/min", latency: "220 ms", sla: "99.99%", support: "24/7 Dedicated", deployment: "Hybrid / Cloud" },
    },
  ];

  const products = [];
  for (const p of productSeeds) {
    const created = await prisma.product.create({
      data: {
        sku: p.sku,
        name: p.name,
        category: p.category,
        price: p.price,
        rating: p.rating,
        stock: p.stock,
        status: p.status,
        tier: p.tier,
        warrantyMonths: p.warrantyMonths,
        description: p.description,
        specsJson: JSON.stringify(p.specs),
      },
    });
    products.push(created);
  }

  console.log("Seeding 50 orders spanning 3 months...");
  const regions = ["NA", "EMEA", "APAC", "LATAM"];
  const orderStatuses = ["completed", "completed", "completed", "completed", "pending", "cancelled", "refunded"];
  const orders = [];

  for (let i = 0; i < 50; i++) {
    const dayOffset = Math.floor((i * 88) / 49); // 0 to 88 days ago (~3 months)
    const user = users[i % users.length];
    const product = products[(i * 3) % products.length];
    const quantity = (i % 4) + 1;
    const totalAmount = Number((product.price * quantity).toFixed(2));
    const status = i < 6 ? "pending" : orderStatuses[i % orderStatuses.length];
    const region = regions[i % regions.length];
    const createdAt = daysAgo(dayOffset, 9 + (i % 9));

    const order = await prisma.order.create({
      data: {
        orderNumber: `ORD-${2001 + i}`,
        userId: user.id,
        productId: product.id,
        quantity,
        totalAmount,
        status,
        region,
        createdAt,
      },
    });
    orders.push(order);
  }

  console.log("Seeding 40 payments (including #P-1042 and 6 varied failures)...");
  const failedConfigs: Record<
    number,
    { code: string; paymentCode: string; reason: string; method: string; gateway: string }
  > = {
    2: {
      paymentCode: "P-1042",
      code: "INSUFFICIENT_FUNDS",
      reason:
        "Issuing bank declined the charge due to insufficient available funds on corporate Visa ending in 4821. Retry with backup payment method or request wire settlement.",
      method: "card",
      gateway: "StripeCore",
    },
    7: {
      paymentCode: "P-1038",
      code: "CARD_EXPIRED",
      reason:
        "Card expiration date (09/26) passed prior to recurring settlement attempt. Customer must update billing card in portal.",
      method: "card",
      gateway: "StripeCore",
    },
    13: {
      paymentCode: "P-1034",
      code: "FRAUD_SUSPECTED",
      reason:
        "Gateway risk engine flagged velocity anomaly (3 high-value attempts from unrecognized ASN in 10 minutes). Manual identity review required.",
      method: "card",
      gateway: "AdyenShield",
    },
    19: {
      paymentCode: "P-1029",
      code: "GATEWAY_TIMEOUT",
      reason:
        "Upstream acquirer processor timed out after 30,000ms during authorization handshake. Safe to retry idempotently.",
      method: "ach",
      gateway: "AdyenShield",
    },
    26: {
      paymentCode: "P-1021",
      code: "3DS_AUTH_FAILED",
      reason:
        "Cardholder failed or abandoned 3D Secure 2.0 Strong Customer Authentication (PSD2 SCA) challenge.",
      method: "card",
      gateway: "StripeCore",
    },
    33: {
      paymentCode: "P-1015",
      code: "DO_NOT_HONOR",
      reason:
        "Generic issuing bank refusal (ISO 8583 code 05 - Do Not Honor). Cardholder should contact bank to whitelist merchant.",
      method: "wire",
      gateway: "BraintreeEnterprise",
    },
  };

  const methods = ["card", "wire", "ach", "wallet"];
  const gateways = ["StripeCore", "AdyenShield", "BraintreeEnterprise"];
  let seqCode = 1001;

  for (let i = 0; i < 40; i++) {
    const order = orders[i];
    const failCfg = failedConfigs[i];

    let paymentCode: string;
    if (failCfg) {
      paymentCode = failCfg.paymentCode;
    } else {
      // Avoid colliding with reserved failure codes
      const reserved = new Set(["P-1042", "P-1038", "P-1034", "P-1029", "P-1021", "P-1015"]);
      while (reserved.has(`P-${seqCode}`)) {
        seqCode++;
      }
      paymentCode = `P-${seqCode}`;
      seqCode++;
    }

    let status = "succeeded";
    let failureCode: string | null = null;
    let failureReason: string | null = null;
    let method = methods[i % methods.length];
    let gateway = gateways[i % gateways.length];

    if (failCfg) {
      status = "failed";
      failureCode = failCfg.code;
      failureReason = failCfg.reason;
      method = failCfg.method;
      gateway = failCfg.gateway;
    } else if (i === 5 || i === 18) {
      status = "pending";
    } else if (i === 11 || i === 29) {
      status = "refunded";
    }

    await prisma.payment.create({
      data: {
        paymentCode,
        orderId: order.id,
        amount: order.totalAmount,
        currency: "USD",
        method,
        status,
        failureCode,
        failureReason,
        gateway,
        processedAt: status === "pending" ? null : order.createdAt,
        createdAt: order.createdAt,
      },
    });
  }

  console.log("Seeding sample reports and audit logs...");
  const now = new Date();
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);

  await prisma.report.create({
    data: {
      title: "Last Month Revenue & Order Summary",
      type: "revenue_summary",
      dateRangeStart: lastMonthStart,
      dateRangeEnd: lastMonthEnd,
      filtersJson: JSON.stringify({ region: "ALL" }),
      summaryJson: JSON.stringify({
        totalOrders: 17,
        totalRevenue: 24890.5,
        avgOrderValue: 1464.15,
        succeededPayments: 14,
        failedPayments: 2,
        rows: [
          { label: "Hardware", orders: 5, revenue: 9420 },
          { label: "Cloud", orders: 5, revenue: 5890 },
          { label: "Security", orders: 4, revenue: 5130 },
          { label: "Analytics", orders: 3, revenue: 4450.5 },
        ],
      }),
      createdById: "usr_analyst",
    },
  });

  await prisma.report.create({
    data: {
      title: "90-Day Payment Failure Diagnostic",
      type: "payment_failures",
      dateRangeStart: daysAgo(90),
      dateRangeEnd: now,
      filtersJson: JSON.stringify({ status: "failed" }),
      summaryJson: JSON.stringify({
        totalFailed: 6,
        totalAtRiskAmount: 11842.0,
        topFailureCode: "INSUFFICIENT_FUNDS",
        rows: [
          { code: "INSUFFICIENT_FUNDS", count: 1, payment: "P-1042" },
          { code: "CARD_EXPIRED", count: 1, payment: "P-1038" },
          { code: "FRAUD_SUSPECTED", count: 1, payment: "P-1034" },
          { code: "GATEWAY_TIMEOUT", count: 1, payment: "P-1029" },
          { code: "3DS_AUTH_FAILED", count: 1, payment: "P-1021" },
          { code: "DO_NOT_HONOR", count: 1, payment: "P-1015" },
        ],
      }),
      createdById: "usr_admin",
    },
  });

  await recordAuditLog({
    actorId: "usr_admin",
    actorRole: "admin",
    source: "system",
    action: "database.seed",
    resourceType: "System",
    resourceId: "seed-v1",
    status: "success",
    details: { products: 20, orders: 50, payments: 40, failedPayments: 6 },
    createdAt: daysAgo(2, 8),
  });
  await recordAuditLog({
    actorId: "usr_analyst",
    actorRole: "analyst",
    source: "manual_ui",
    action: "report.generate",
    resourceType: "Report",
    resourceId: "revenue_summary",
    status: "success",
    details: { title: "Last Month Revenue & Order Summary" },
    createdAt: daysAgo(1, 14),
  });
  await recordAuditLog({
    actorId: "usr_viewer",
    actorRole: "viewer",
    source: "manual_ui",
    action: "payment.inspect",
    resourceType: "Payment",
    resourceId: "P-1042",
    status: "success",
    details: { failureCode: "INSUFFICIENT_FUNDS" },
    createdAt: daysAgo(0, 9),
  });

  console.log("Seed complete!");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
