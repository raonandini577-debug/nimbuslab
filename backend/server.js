const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(cors());
app.use(express.json());

// ==========================================
// CENTRAL CONFIG (EDIT HERE FOR LIVE VIVA)
// ==========================================
const CONFIG = {
  ROLL_NO: "2500320100753",
  PROBLEM_ID: 1,
  TENANT_QUOTA: { vcpu: 8, ram: 16 },
  FLAVORS: {
    small:  { vcpu: 1, ram: 2, ratePerMin: 5 },
    medium: { vcpu: 2, ram: 4, ratePerMin: 10 },
    large:  { vcpu: 4, ram: 8, ratePerMin: 20 }
  }
};

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error("Missing Supabase environment variables");
}

const supabase = createClient(supabaseUrl, supabaseKey);

// MANDATORY HEALTH ENDPOINT
app.get('/health', (req, res) => {
  res.json({
    roll_no: CONFIG.ROLL_NO,
    problem: CONFIG.PROBLEM_ID,
    commit: (process.env.RENDER_GIT_COMMIT || "local").slice(0, 7)
  });
});

// GET FULL CLUSTER & TENANT STATE

app.get('/api/state', async (req, res) => {
  const { data: hosts, error: hostsError } =
    await supabase.from('hosts').select('*').order('id');

  if (hostsError) {
    return res.status(500).json({
      error: "Hosts query failed",
      details: hostsError.message
    });
  }

  const { data: vms, error: vmsError } =
    await supabase.from('vms').select('*').order('id', { ascending: false });

  if (vmsError) {
    return res.status(500).json({
      error: "VM query failed",
      details: vmsError.message
    });
  }

  const { data: logs, error: logsError } =
    await supabase.from('logs').select('*').order('id', { ascending: false }).limit(50);

  if (logsError) {
    return res.status(500).json({
      error: "Logs query failed",
      details: logsError.message
    });
  }

  res.json({ config: CONFIG, hosts, vms, logs });
});


// LAUNCH VM
app.post('/api/vms', async (req, res) => {
 const { tenant, name, flavor, os } = req.body;
  console.log("Received OS:", os);
const spec = CONFIG.FLAVORS[flavor];
  if (!spec) return res.status(400).json({ error: "Invalid flavor" });

  const { data: activeVms } = await supabase.from('vms').select('*').eq('tenant', tenant).eq('status', 'RUNNING');
  const usedVcpu = (activeVms || []).reduce((s, v) => s + v.vcpu, 0);
  const usedRam = (activeVms || []).reduce((s, v) => s + v.ram, 0);

  if (usedVcpu + spec.vcpu > CONFIG.TENANT_QUOTA.vcpu || usedRam + spec.ram > CONFIG.TENANT_QUOTA.ram) {
    return res.status(400).json({ error: `Quota Exceeded! (${usedVcpu}/${CONFIG.TENANT_QUOTA.vcpu} vCPU used)` });
  }

  const { data: hosts } = await supabase.from('hosts').select('*').order('id');
  const host = (hosts || []).find(h => (h.total_vcpu - h.used_vcpu) >= spec.vcpu && (h.total_ram - h.used_ram) >= spec.ram);
  if (!host) return res.status(400).json({ error: "Cluster Full! No host has enough capacity." });

  const id = Date.now();
const vmName = name || `VM-${id.toString().slice(-4)}`;

await supabase.from('hosts').update({
  used_vcpu: host.used_vcpu + spec.vcpu,
  used_ram: host.used_ram + spec.ram
}).eq('id', host.id);

await supabase.from('vms').insert([{
  id,
  tenant,
  name: vmName,
  flavor,
  os,
  vcpu: spec.vcpu,
  ram: spec.ram,
  rate_per_min: spec.ratePerMin,
  host_id: host.id,
  status: 'RUNNING',
  last_started: Date.now(),
  accumulated_ms: 0
}]);
 const { error: logError } = await supabase.from('logs').insert([{
  time: new Date().toLocaleTimeString(),
  tenant,
  action: 'CREATE',
  details: `Launched "${vmName}" (${spec.vcpu} vCPU, ${spec.ram}GB) on ${host.id}`
}]);

if (logError) {
  console.error('Event log insertion failed:', logError.message);
}

  res.json({ ok: true });
});

// START / STOP / TERMINATE VM
app.post('/api/vms/:id/action', async (req, res) => {
  const { action } = req.body;
  const id = Number(req.params.id);
  const { data: vm } = await supabase.from('vms').select('*').eq('id', id).single();
  if (!vm) return res.status(404).json({ error: "VM not found" });

  const { data: host } = await supabase.from('hosts').select('*').eq('id', vm.host_id).single();

  if (action === 'STOP' && vm.status === 'RUNNING') {
    const elapsed = Date.now() - Number(vm.last_started);
    await supabase.from('vms').update({ status: 'STOPPED', accumulated_ms: Number(vm.accumulated_ms) + elapsed }).eq('id', id);
    await supabase.from('hosts').update({ used_vcpu: host.used_vcpu - vm.vcpu, used_ram: host.used_ram - vm.ram }).eq('id', host.id);
    await supabase.from('logs').insert([{ time: new Date().toLocaleTimeString(), tenant: vm.tenant, action: 'STOP', details: `Stopped "${vm.name}"` }]);
  } else if (action === 'START' && vm.status === 'STOPPED') {
    if ((host.total_vcpu - host.used_vcpu) < vm.vcpu || (host.total_ram - host.used_ram) < vm.ram) {
      return res.status(400).json({ error: "Host does not have enough free capacity." });
    }
    await supabase.from('vms').update({ status: 'RUNNING', last_started: Date.now() }).eq('id', id);
    await supabase.from('hosts').update({ used_vcpu: host.used_vcpu + vm.vcpu, used_ram: host.used_ram + vm.ram }).eq('id', host.id);
    await supabase.from('logs').insert([{ time: new Date().toLocaleTimeString(), tenant: vm.tenant, action: 'START', details: `Started "${vm.name}"` }]);
  } else if (action === 'TERMINATE') {
    const elapsed = vm.status === 'RUNNING' ? (Date.now() - Number(vm.last_started)) : 0;
    if (vm.status === 'RUNNING') {
      await supabase.from('hosts').update({ used_vcpu: host.used_vcpu - vm.vcpu, used_ram: host.used_ram - vm.ram }).eq('id', host.id);
    }
    await supabase.from('vms').update({ status: 'TERMINATED', accumulated_ms: Number(vm.accumulated_ms) + elapsed }).eq('id', id);
    await supabase.from('logs').insert([{ time: new Date().toLocaleTimeString(), tenant: vm.tenant, action: 'TERMINATE', details: `Terminated "${vm.name}"` }]);
  }
  res.json({ ok: true });
});

// MIGRATE VM
app.post('/api/vms/:id/migrate', async (req, res) => {
  const { targetHostId } = req.body;
  const id = Number(req.params.id);
  const { data: vm } = await supabase.from('vms').select('*').eq('id', id).single();
  const { data: oldHost } = await supabase.from('hosts').select('*').eq('id', vm.host_id).single();
  const { data: newHost } = await supabase.from('hosts').select('*').eq('id', targetHostId).single();

  if (vm.status === 'RUNNING') {
    if ((newHost.total_vcpu - newHost.used_vcpu) < vm.vcpu || (newHost.total_ram - newHost.used_ram) < vm.ram) {
      return res.status(400).json({ error: `Migration failed: ${targetHostId} is full.` });
    }
    await supabase.from('hosts').update({ used_vcpu: oldHost.used_vcpu - vm.vcpu, used_ram: oldHost.used_ram - vm.ram }).eq('id', oldHost.id);
    await supabase.from('hosts').update({ used_vcpu: newHost.used_vcpu + vm.vcpu, used_ram: newHost.used_ram + vm.ram }).eq('id', newHost.id);
  }
  await supabase.from('vms').update({ host_id: targetHostId }).eq('id', id);
  await supabase.from('logs').insert([{ time: new Date().toLocaleTimeString(), tenant: vm.tenant, action: 'MIGRATE', details: `Migrated "${vm.name}" from ${vm.host_id} -> ${targetHostId}` }]);
  res.json({ ok: true });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`NimbusLab backend running on ${PORT}`));
