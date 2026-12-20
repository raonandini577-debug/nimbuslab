# 1. Project Overview
* Project Name: NimbusLab - Mini IaaS Console
* Roll Number: 2500320100753
* Problem Number: Problem 1
* Summary: Multi-tenant mini IaaS console for VM lifecycle, live migration, resource pooling, and metered billing.

# 2. System Parameters & Configuration
All tunable parameters are centralized in backend/server.js inside the CONFIG object (lines 12-21) and seeded in Supabase hosts:
* Physical Host Pool: Host-Alpha (16 vCPU, 32 GB RAM), Host-Beta (16 vCPU, 32 GB RAM), Host-Gamma (8 vCPU, 16 GB RAM)
* Per-Tenant Quota: 8 vCPU, 16 GB RAM
* VM Flavors & Rates: Small (1 vCPU, 2 GB RAM @ Rs 5/min), Medium (2 vCPU, 4 GB RAM @ Rs 10/min), Large (4 vCPU, 8 GB RAM @ Rs 20/min)

# 3. Technical Architecture
Client Browser ---> GitHub Pages (Static Frontend: index.html) ---> Render Web Service (Node.js + Express API) ---> Supabase PostgreSQL (Database: hosts, vms, logs)
* Service Models Used: SaaS/Static Hosting (GitHub Pages), PaaS (Render Node.js runtime), DBaaS (Supabase managed PostgreSQL), and simulated IaaS (NimbusLab control plane).
* Stateless Design: Zero state is stored in Node.js memory or local disk; all host capacities, VM states, and event logs persist in Supabase Postgres.

# 4. Proof of Zero Cost
* GitHub Pages: Free static site hosting ($0/month).
* Render: Free Web Service tier (0.1 CPU, 512 MB RAM, $0/month).
* Supabase: Free PostgreSQL database tier (500 MB storage, $0/month).
* Confirmation: No credit card or debit card was entered on any platform.

# 5. Scaling to 800 Users
* Bottlenecks: Render free tier single instance CPU/RAM limits, cold-start spin-down after 15 minutes of inactivity, and concurrent database write contention on host capacity updates during burst VM launches.
* Elasticity Strategy: Enable horizontal auto-scaling across multiple stateless Express replicas behind Render's load balancer, add connection pooling via Supabase's Transaction Pooler, and introduce Redis caching for read-heavy /api/state polling.

# 6. Local Setup & API Endpoints
* Environment Variables (.env): SUPABASE_KEY (Supabase publishable API key), PORT (default 3000)
* Local Run: cd backend && npm install && SUPABASE_KEY=your_key node server.js
* API Endpoints:
  * GET /health - Returns roll number, problem ID, and short Git commit hash
  * GET /api/state - Fetches physical hosts, tenant VMs, and event logs
  * POST /api/vms - Validates quota, runs First-Fit placement, provisions VM
  * POST /api/vms/:id/action - Handles START, STOP, and TERMINATE transitions
  * POST /api/vms/:id/migrate - Migrates a VM across physical hosts

# 7. Important Links
* Live Frontend UI: https://raonandini577-debug.github.io/nimbuslab/
* Live Backend /health: https://nimbuslab-backend.onrender.com/health
* GitHub Repository: https://github.com/raonandini577-debug/nimbuslab
* Demo Video: [ADD_YOUR_YOUTUBE_OR_GDRIVE_LINK_BEFORE_SUBMITTING]

# 8. Declaration
I declare that this project was built individually by Roll No. 2500320100753 for Cloud Hackathon 2026. AI assistance was used for architecture guidance, boilerplate generation, and debugging.
