import type {
  ConnectedQpuNode,
  JepaMeshRecommendation,
  JepaMeshSystemRole,
  JepaProblemCategory,
  JepaRefinementMode,
  QpuCatalogSystem,
  QpuHardwareModality,
  QpuProblemDomain,
  QpuProviderId,
  QpuProviderSplitShare,
} from '../types/workbench.ts';

export const WORKBENCHQ_PLATFORM_FEE_PCT = 25;
export const QPU_API_PAYOUT_PCT = 75;

export const QPU_MODALITY_LABELS: Record<QpuHardwareModality, string> = {
  superconducting: 'Superconducting',
  trapped_ion: 'Trapped Ion',
  neutral_atom: 'Neutral Atom',
  photonic: 'Photonic',
  annealing: 'Annealing',
};

export const QPU_DOMAIN_LABELS: Record<QpuProblemDomain, string> = {
  metals_catalysis: 'Metals, Alloys & Catalysis',
  battery_chemistry: 'Battery Electrolytes & Chemistry',
  optimization_qaoa: 'Combinatorial QAOA & Routing',
  qec_fault_tolerant: 'Surface-Code QEC & Logical Qubits',
  cryptography_factoring: 'Cryptographic Factoring & Shor',
  fluid_cfd_materials: 'CFD Turbulence & Lattice PDEs',
  quantum_ml_sampling: 'Quantum Sampling & Kernel ML',
};

export const JEPA_CATEGORY_LABELS: Record<JepaProblemCategory, string> = {
  materials_science: 'Materials Science & Metallurgy',
  optimization: 'Combinatorial Optimization',
  molecular_simulation: 'Molecular Simulation & Chemistry',
  qec_research: 'Fault-Tolerant QEC Research',
  general_quantum: 'General Quantum Computing',
};

export const PROBLEM_PRESET_PROMPTS: Array<{
  id: string;
  label: string;
  category: JepaProblemCategory;
  domain: QpuProblemDomain;
  prompt: string;
}> = [
  {
    id: 'metals_alloy',
    label: 'Materials Science: Alloys & Catalysts',
    category: 'materials_science',
    domain: 'metals_catalysis',
    prompt: 'Simulate titanium-lithium & FeMoCo d-orbital electron correlation for corrosion-resistant metallurgy and catalysis',
  },
  {
    id: 'portfolio_qaoa',
    label: 'Optimization: 240-Node QAOA',
    category: 'optimization',
    domain: 'optimization_qaoa',
    prompt: 'Solve a 240-variable weighted MaxCut & logistics scheduling QAOA optimization problem with lowest cost per shot',
  },
  {
    id: 'battery_solid',
    label: 'Molecular Simulation: Solid-State Li2S',
    category: 'molecular_simulation',
    domain: 'battery_chemistry',
    prompt: 'Compute ground-state energy and ion transport barriers for solid-state lithium sulfide molecular electrolytes',
  },
  {
    id: 'surface_qec',
    label: 'QEC: Below-Threshold Surface Code',
    category: 'qec_research',
    domain: 'qec_fault_tolerant',
    prompt: 'Run real-time distance-7 surface-code syndrome decoding and logical memory preservation across hybrid QPUs',
  },
  {
    id: 'fluid_cfd',
    label: 'Materials Science: Lattice CFD Stress',
    category: 'materials_science',
    domain: 'fluid_cfd_materials',
    prompt: 'Solve variational Navier-Stokes lattice boundary conditions and thermal stress tensors on wide qubit meshes',
  },
  {
    id: 'qml_sampling',
    label: 'Sampling: Quantum Kernels & Boson',
    category: 'general_quantum',
    domain: 'quantum_ml_sampling',
    prompt: 'Generate high-dimensional quantum kernel feature embeddings and Boson/QBM probability distributions',
  },
];

export const QPU_CATALOG_SYSTEMS: QpuCatalogSystem[] = [
  // --- CURRENTLY AVAILABLE QUANTUM COMPUTERS ---
  {
    id: 'google_willow_105q',
    name: 'Willow 105Q',
    vendorName: 'Google Quantum AI',
    apiSettlementCompany: 'Google Quantum AI',
    providerId: 'google_quantum',
    backendId: 'google_willow_105q',
    availability: 'available_now',
    releaseWindow: 'Live · GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '105Q 2D Transmon Grid · Tunable Couplers',
    physicalQubits: 105,
    logicalQubitsEstimate: 1,
    connectivity: '2D nearest-neighbor (avg degree 3.4)',
    t1Us: 68,
    t2Us: 89,
    twoQubitErrorPct: 0.33,
    gateTimeLabel: '40 ns CZ',
    nativeGates: 'CZ, √iSWAP, PhasedXZ',
    bestDomains: ['qec_fault_tolerant', 'metals_catalysis', 'quantum_ml_sampling'],
    summary: 'Below-threshold distance-7 surface code processor with 40 ns CZ gates and rapid syndrome cycling.',
    endpointUrl: 'https://quantumai.google/',
    pricing: {
      perTaskUsd: 1.2,
      perShotUsd: 0.0095,
      per1kShotsUsd: 9.5,
      tokensPer1kShots: 640,
      billingUnitNote: '$0.0095/shot + $1.20/task · 640 tok/1k shots',
    },
  },
  {
    id: 'ibm_marrakesh_156q',
    name: 'Heron r2 · Marrakesh',
    vendorName: 'IBM Quantum',
    apiSettlementCompany: 'IBM Quantum',
    providerId: 'ibm',
    backendId: 'ibm_marrakesh',
    availability: 'available_now',
    releaseWindow: 'Live · GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '156Q Heron r2 Heavy-Hex Tunable Coupler',
    physicalQubits: 156,
    logicalQubitsEstimate: 4,
    connectivity: 'Heavy-Hex (156Q, low-crosstalk)',
    t1Us: 195,
    t2Us: 155,
    twoQubitErrorPct: 0.25,
    gateTimeLabel: '68 ns CZ',
    nativeGates: 'CZ, ID, RX, RZ, RZZ, SX, X',
    bestDomains: ['metals_catalysis', 'battery_chemistry', 'fluid_cfd_materials', 'qec_fault_tolerant'],
    summary: 'Flagship 156Q Heron r2 processor tuned for low-crosstalk fractional RZZ gates and chemistry ansatzes.',
    endpointUrl: 'https://api.quantum-computing.ibm.com/runtime/jobs',
    pricing: {
      perTaskUsd: 0.45,
      perShotUsd: 0.008,
      per1kShotsUsd: 8.0,
      tokensPer1kShots: 520,
      billingUnitNote: '$1.60/QPU-s (~$0.008/shot) · 520 tok/1k shots',
    },
  },
  {
    id: 'ibm_fez_156q',
    name: 'Heron r2 · Fez',
    vendorName: 'IBM Quantum',
    apiSettlementCompany: 'IBM Quantum',
    providerId: 'ibm',
    backendId: 'ibm_fez',
    availability: 'available_now',
    releaseWindow: 'Live · GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '156Q Heron r2 Heavy-Hex Tunable Coupler',
    physicalQubits: 156,
    logicalQubitsEstimate: 4,
    connectivity: 'Heavy-Hex (degree 2–3)',
    t1Us: 175,
    t2Us: 138,
    twoQubitErrorPct: 0.28,
    gateTimeLabel: '68 ns CZ',
    nativeGates: 'CZ, ID, RX, RZ, RZZ, SX, X',
    bestDomains: ['battery_chemistry', 'optimization_qaoa', 'fluid_cfd_materials'],
    summary: 'High-throughput 156Q Heron r2 production rack supporting parallel QAOA & VQE runtime primitives.',
    endpointUrl: 'https://api.quantum-computing.ibm.com/runtime/jobs',
    pricing: {
      perTaskUsd: 0.4,
      perShotUsd: 0.0076,
      per1kShotsUsd: 7.6,
      tokensPer1kShots: 500,
      billingUnitNote: '$1.60/QPU-s (~$0.0076/shot) · 500 tok/1k shots',
    },
  },
  {
    id: 'ibm_torino_133q',
    name: 'Heron r1 · Torino',
    vendorName: 'IBM Quantum',
    apiSettlementCompany: 'IBM Quantum',
    providerId: 'ibm',
    backendId: 'ibm_torino',
    availability: 'available_now',
    releaseWindow: 'Live · GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '133Q Heron r1 Heavy-Hex Tunable Coupler',
    physicalQubits: 133,
    logicalQubitsEstimate: 3,
    connectivity: 'Heavy-Hex (133Q)',
    t1Us: 185,
    t2Us: 140,
    twoQubitErrorPct: 0.38,
    gateTimeLabel: '72 ns CZ',
    nativeGates: 'CZ, ID, RX, RZ, SX, X',
    bestDomains: ['optimization_qaoa', 'fluid_cfd_materials', 'quantum_ml_sampling'],
    summary: 'Stable 133Q Heron r1 cluster ideal for batched dynamic circuits and hybrid classical feedback.',
    endpointUrl: 'https://api.quantum-computing.ibm.com/runtime/jobs',
    pricing: {
      perTaskUsd: 0.35,
      perShotUsd: 0.0068,
      per1kShotsUsd: 6.8,
      tokensPer1kShots: 440,
      billingUnitNote: '$1.40/QPU-s (~$0.0068/shot) · 440 tok/1k shots',
    },
  },
  {
    id: 'ibm_brisbane_127q',
    name: 'Eagle r3 · Brisbane',
    vendorName: 'IBM Quantum',
    apiSettlementCompany: 'IBM Quantum',
    providerId: 'ibm',
    backendId: 'ibm_brisbane',
    availability: 'available_now',
    releaseWindow: 'Live · GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '127Q Eagle r3 Heavy-Hex Fixed Coupler',
    physicalQubits: 127,
    logicalQubitsEstimate: 2,
    connectivity: 'Heavy-Hex (127Q)',
    t1Us: 228,
    t2Us: 145,
    twoQubitErrorPct: 0.74,
    gateTimeLabel: '660 ns ECR',
    nativeGates: 'ECR, ID, RZ, SX, X',
    bestDomains: ['optimization_qaoa', 'quantum_ml_sampling'],
    summary: 'Long-T1 utility workhorse best paired with JEPA zero-noise extrapolation for cost-efficient sweeps.',
    endpointUrl: 'https://api.quantum-computing.ibm.com/runtime/jobs',
    pricing: {
      perTaskUsd: 0.25,
      perShotUsd: 0.0052,
      per1kShotsUsd: 5.2,
      tokensPer1kShots: 340,
      billingUnitNote: '$0.0052/shot + $0.25/task · 340 tok/1k shots',
    },
  },
  {
    id: 'quantinuum_h2_1',
    name: 'System Model H2-1',
    vendorName: 'Quantinuum',
    apiSettlementCompany: 'Quantinuum',
    providerId: 'quantinuum',
    backendId: 'quantinuum_h2_1',
    availability: 'available_now',
    releaseWindow: 'Live · GA',
    hardwareModality: 'trapped_ion',
    meshModality: 'trapped_ion_32q',
    architecture: '56Q QCCD Racetrack Trapped Ion (Yb-171)',
    physicalQubits: 56,
    logicalQubitsEstimate: 12,
    connectivity: 'All-to-All optical shuttling',
    t1Us: 2000,
    t2Us: 1500,
    twoQubitErrorPct: 0.14,
    gateTimeLabel: '15 µs ZZPhase',
    nativeGates: 'ZZPhase, RXY, RZ, MeasureReset',
    bestDomains: ['metals_catalysis', 'battery_chemistry', 'qec_fault_tolerant', 'cryptography_factoring'],
    summary: 'Highest commercial 2Q fidelity (99.86%) with all-to-all connectivity and mid-circuit measurement.',
    endpointUrl: 'https://www.quantinuum.com/',
    pricing: {
      perTaskUsd: 2.5,
      perShotUsd: 0.029,
      per1kShotsUsd: 29.0,
      tokensPer1kShots: 1850,
      billingUnitNote: '$0.029/shot + $2.50/task · 1,850 tok/1k shots',
    },
  },
  {
    id: 'ionq_forte_enterprise',
    name: 'Forte Enterprise 36Q',
    vendorName: 'IonQ Cloud',
    apiSettlementCompany: 'IonQ Inc.',
    providerId: 'ionq',
    backendId: 'ionq.qpu.forte-1',
    availability: 'available_now',
    releaseWindow: 'Live · GA',
    hardwareModality: 'trapped_ion',
    meshModality: 'trapped_ion_32q',
    architecture: '36Q #AQ 36 Acousto-Optic Trapped Ion',
    physicalQubits: 36,
    logicalQubitsEstimate: 4,
    connectivity: 'All-to-All optical chain',
    t1Us: 1200,
    t2Us: 950,
    twoQubitErrorPct: 0.21,
    gateTimeLabel: '95 µs MS',
    nativeGates: 'GPI, GPI2, MS, ZZ',
    bestDomains: ['metals_catalysis', 'battery_chemistry', 'quantum_ml_sampling'],
    summary: 'Enterprise rack-mounted trapped ion machine delivering #AQ 36 depth for molecular & metal spin Hamiltonians.',
    endpointUrl: 'https://api.ionq.co/v0.3/jobs',
    pricing: {
      perTaskUsd: 0.3,
      perShotUsd: 0.0185,
      per1kShotsUsd: 18.5,
      tokensPer1kShots: 1200,
      billingUnitNote: '$0.0185/shot + $0.30/task · 1,200 tok/1k shots',
    },
  },
  {
    id: 'quera_aquila_256q',
    name: 'Aquila 256Q',
    vendorName: 'QuEra Computing',
    apiSettlementCompany: 'QuEra Computing',
    providerId: 'quera',
    backendId: 'quera.aquila',
    availability: 'available_now',
    releaseWindow: 'Live · GA',
    hardwareModality: 'neutral_atom',
    meshModality: 'neutral_atom_64q',
    architecture: '256Q Rb-87 Programmable Rydberg Array',
    physicalQubits: 256,
    logicalQubitsEstimate: 6,
    connectivity: 'Programmable 2D geometry (up to 256 sites)',
    t1Us: 420,
    t2Us: 260,
    twoQubitErrorPct: 0.52,
    gateTimeLabel: '250 ns Rydberg',
    nativeGates: 'Analog Rabi/Detuning + CZ',
    bestDomains: ['metals_catalysis', 'optimization_qaoa', 'fluid_cfd_materials'],
    summary: '256-atom analog/digital Hamiltonian simulator unmatched for magnetic alloy lattices & MIS graph optimization.',
    endpointUrl: 'https://api.quera.com/v1/tasks',
    pricing: {
      perTaskUsd: 0.3,
      perShotUsd: 0.01,
      per1kShotsUsd: 10.0,
      tokensPer1kShots: 680,
      billingUnitNote: '$0.010/shot + $0.30/task · 680 tok/1k shots',
    },
  },
  {
    id: 'rigetti_ankaa_3',
    name: 'Ankaa-3 84Q',
    vendorName: 'Rigetti QCS',
    apiSettlementCompany: 'Rigetti Computing',
    providerId: 'rigetti',
    backendId: 'ankaa-3',
    availability: 'available_now',
    releaseWindow: 'Live · GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '84Q Square-Lattice Tunable Coupler',
    physicalQubits: 84,
    logicalQubitsEstimate: 2,
    connectivity: '4-regular 2D grid',
    t1Us: 32,
    t2Us: 28,
    twoQubitErrorPct: 0.55,
    gateTimeLabel: '56 ns iSWAP',
    nativeGates: 'RX, RZ, ISWAP, CZ',
    bestDomains: ['optimization_qaoa', 'fluid_cfd_materials', 'quantum_ml_sampling'],
    summary: 'Low-latency square-lattice superconducting QPU with native iSWAP & Quil-T pulse tuning.',
    endpointUrl: 'https://qcs.rigetti.com/',
    pricing: {
      perTaskUsd: 0.3,
      perShotUsd: 0.0038,
      per1kShotsUsd: 3.8,
      tokensPer1kShots: 280,
      billingUnitNote: '$0.0038/shot + $0.30/task · 280 tok/1k shots',
    },
  },
  {
    id: 'rigetti_cepheus_1_36q',
    name: 'Cepheus-1-36Q',
    vendorName: 'Rigetti QCS',
    apiSettlementCompany: 'Rigetti Computing',
    providerId: 'rigetti',
    backendId: 'cepheus-1-36q',
    availability: 'available_now',
    releaseWindow: 'Live · GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '36Q 4×9Q Multi-Chip Modular Tile',
    physicalQubits: 36,
    logicalQubitsEstimate: 1,
    connectivity: '4 coupled 9Q chiplets',
    t1Us: 45,
    t2Us: 38,
    twoQubitErrorPct: 0.5,
    gateTimeLabel: '52 ns iSWAP',
    nativeGates: 'RX, RZ, ISWAP, XY',
    bestDomains: ['optimization_qaoa', 'qec_fault_tolerant'],
    summary: 'Production chiplet-coupled superconducting processor designed for modular multi-die scheduling.',
    endpointUrl: 'https://qcs.rigetti.com/',
    pricing: {
      perTaskUsd: 0.25,
      perShotUsd: 0.0032,
      per1kShotsUsd: 3.2,
      tokensPer1kShots: 240,
      billingUnitNote: '$0.0032/shot + $0.25/task · 240 tok/1k shots',
    },
  },
  {
    id: 'iqm_emerald_54q',
    name: 'IQM Emerald 54Q',
    vendorName: 'IQM Resonance',
    apiSettlementCompany: 'IQM Quantum',
    providerId: 'iqm',
    backendId: 'iqm_emerald_54q',
    availability: 'available_now',
    releaseWindow: 'Live · GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '54Q Square-Lattice Crystal Topology',
    physicalQubits: 54,
    logicalQubitsEstimate: 2,
    connectivity: '4-neighbor planar lattice',
    t1Us: 75,
    t2Us: 62,
    twoQubitErrorPct: 0.41,
    gateTimeLabel: '42 ns CZ',
    nativeGates: 'PRX, CZ, Move',
    bestDomains: ['battery_chemistry', 'fluid_cfd_materials', 'optimization_qaoa'],
    summary: 'European square-lattice superconducting QPU featuring fast 42 ns CZ gates and resonator move ops.',
    endpointUrl: 'https://resonance.meetiqm.com/',
    pricing: {
      perTaskUsd: 0.3,
      perShotUsd: 0.0046,
      per1kShotsUsd: 4.6,
      tokensPer1kShots: 320,
      billingUnitNote: '$0.0046/shot + $0.30/task · 320 tok/1k shots',
    },
  },
  {
    id: 'pasqal_fresnel_100q',
    name: 'Fresnel 100Q',
    vendorName: 'Pasqal Cloud',
    apiSettlementCompany: 'Pasqal',
    providerId: 'pasqal',
    backendId: 'pasqal_fresnel_100q',
    availability: 'available_now',
    releaseWindow: 'Live · GA',
    hardwareModality: 'neutral_atom',
    meshModality: 'neutral_atom_64q',
    architecture: '100Q Neutral-Atom Optical Tweezer QPU',
    physicalQubits: 100,
    logicalQubitsEstimate: 3,
    connectivity: 'Arbitrary 2D graph embedding (100 atoms)',
    t1Us: 480,
    t2Us: 300,
    twoQubitErrorPct: 0.5,
    gateTimeLabel: '300 ns Rydberg',
    nativeGates: 'Pulser Analog + Digital CZ',
    bestDomains: ['metals_catalysis', 'fluid_cfd_materials', 'optimization_qaoa'],
    summary: 'Programmable 100-atom neutral-atom platform purpose-built for condensed matter and graph PDEs.',
    endpointUrl: 'https://www.pasqal.com/',
    pricing: {
      perTaskUsd: 0.35,
      perShotUsd: 0.0075,
      per1kShotsUsd: 7.5,
      tokensPer1kShots: 480,
      billingUnitNote: '$0.0075/shot + $0.35/task · 480 tok/1k shots',
    },
  },
  {
    id: 'xanadu_borealis_216q',
    name: 'Borealis 216-Mode Photonic',
    vendorName: 'Xanadu Cloud',
    apiSettlementCompany: 'Xanadu Quantum',
    providerId: 'xanadu',
    backendId: 'xanadu_borealis_216q',
    availability: 'available_now',
    releaseWindow: 'Live · Cloud',
    hardwareModality: 'photonic',
    meshModality: 'neutral_atom_64q',
    architecture: '216-Mode Time-Bin Multiplexed Photonic',
    physicalQubits: 216,
    logicalQubitsEstimate: 4,
    connectivity: '3D programmable loop cluster',
    t1Us: 310,
    t2Us: 240,
    twoQubitErrorPct: 0.48,
    gateTimeLabel: '16 ns optical loop',
    nativeGates: 'Squeeze, Beamsplitter, PNR Detect',
    bestDomains: ['quantum_ml_sampling', 'battery_chemistry', 'fluid_cfd_materials'],
    summary: 'Room-temperature photonic processor excelling at vibronic spectroscopy and Gaussian boson sampling.',
    endpointUrl: 'https://www.xanadu.ai/',
    pricing: {
      perTaskUsd: 0.3,
      perShotUsd: 0.0055,
      per1kShotsUsd: 5.5,
      tokensPer1kShots: 360,
      billingUnitNote: '$0.0055/shot + $0.30/task · 360 tok/1k shots',
    },
  },
  {
    id: 'dwave_advantage2_4400q',
    name: 'Advantage2 (4,400+Q)',
    vendorName: 'D-Wave Leap',
    apiSettlementCompany: 'D-Wave Quantum',
    providerId: 'dwave',
    backendId: 'dwave_advantage2_4400q',
    availability: 'available_now',
    releaseWindow: 'Live · GA',
    hardwareModality: 'annealing',
    meshModality: 'superconducting_50q',
    architecture: '4,400+Q Zephyr 20-Way Flux Qubits',
    physicalQubits: 4400,
    logicalQubitsEstimate: 440,
    connectivity: 'Zephyr 20-way non-planar graph',
    t1Us: 25,
    t2Us: 18,
    twoQubitErrorPct: 0.6,
    gateTimeLabel: '5 µs anneal',
    nativeGates: 'QUBO / Ising Transverse Field',
    bestDomains: ['optimization_qaoa', 'metals_catalysis', 'quantum_ml_sampling'],
    summary: 'Massive 4,400+ qubit Zephyr annealer ideal for large spin-glass ground states & alloy phase screening.',
    endpointUrl: 'https://cloud.dwavesys.com/',
    pricing: {
      perTaskUsd: 0.2,
      perShotUsd: 0.0014,
      per1kShotsUsd: 1.4,
      tokensPer1kShots: 160,
      billingUnitNote: '$0.0014/read + $0.20/task · 160 tok/1k reads',
    },
  },
  {
    id: 'aws_braket_garnet',
    name: 'Braket Multi-QPU Router',
    vendorName: 'Amazon Braket',
    apiSettlementCompany: 'AWS Braket',
    providerId: 'aws_braket',
    backendId: 'braket_iqm_garnet',
    availability: 'available_now',
    releaseWindow: 'Live · Multi-Region',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: 'Braket Unified Dispatcher (Garnet / Aria / Aquila)',
    physicalQubits: 54,
    logicalQubitsEstimate: 2,
    connectivity: 'Multi-region AWS QPU queue routing',
    t1Us: 95,
    t2Us: 72,
    twoQubitErrorPct: 0.42,
    gateTimeLabel: '45 ns CZ',
    nativeGates: 'OpenQASM 3.0 · Braket IR',
    bestDomains: ['optimization_qaoa', 'battery_chemistry', 'fluid_cfd_materials'],
    summary: 'Region-agnostic Braket scheduler spilling burst circuits seamlessly across Garnet, Aria, and Aquila.',
    endpointUrl: 'https://aws.amazon.com/braket/',
    pricing: {
      perTaskUsd: 0.3,
      perShotUsd: 0.0048,
      per1kShotsUsd: 4.8,
      tokensPer1kShots: 340,
      billingUnitNote: '$0.0048/shot + $0.30/task · 340 tok/1k shots',
    },
  },

  // --- UPCOMING ROADMAP QUANTUM COMPUTERS ---
  {
    id: 'quantinuum_helios_98q',
    name: 'Quantinuum Helios (98Q)',
    vendorName: 'Quantinuum',
    apiSettlementCompany: 'Quantinuum',
    providerId: 'quantinuum',
    backendId: 'quantinuum_helios_98q',
    availability: 'upcoming',
    releaseWindow: 'Early 2027 · Reservation',
    hardwareModality: 'trapped_ion',
    meshModality: 'trapped_ion_32q',
    architecture: '98Q Optical-Trap 2D QCCD Barium/Ytterbium',
    physicalQubits: 98,
    logicalQubitsEstimate: 24,
    connectivity: 'All-to-All 2D junction shuttling',
    t1Us: 2400,
    t2Us: 1900,
    twoQubitErrorPct: 0.09,
    gateTimeLabel: '12 µs ZZPhase',
    nativeGates: 'ZZPhase, RXY, RZ, Logical Syndrome',
    bestDomains: ['metals_catalysis', 'battery_chemistry', 'qec_fault_tolerant', 'cryptography_factoring'],
    summary: 'Next-gen 99.91% 2Q fidelity system built for 24+ logical qubits & strongly correlated transition-metal chemistry.',
    endpointUrl: 'https://www.quantinuum.com/',
    pricing: {
      perTaskUsd: 3.2,
      perShotUsd: 0.036,
      per1kShotsUsd: 36.0,
      tokensPer1kShots: 2250,
      billingUnitNote: '$0.036/shot (reserved) · 2,250 tok/1k shots',
    },
  },
  {
    id: 'ibm_kookaburra_1386q',
    name: 'IBM Kookaburra (1,386Q)',
    vendorName: 'IBM Quantum',
    apiSettlementCompany: 'IBM Quantum',
    providerId: 'ibm',
    backendId: 'ibm_kookaburra_1386q',
    availability: 'upcoming',
    releaseWindow: 'Late 2026–2027 · Roadmap',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '3×462Q Multi-Chip L-Coupler + qLDPC Memory',
    physicalQubits: 1386,
    logicalQubitsEstimate: 36,
    connectivity: 'Multi-chip L-couplers + Heavy-Hex',
    t1Us: 240,
    t2Us: 190,
    twoQubitErrorPct: 0.18,
    gateTimeLabel: '56 ns CZ',
    nativeGates: 'CZ, RZZ, Gross-Code qLDPC',
    bestDomains: ['battery_chemistry', 'metals_catalysis', 'qec_fault_tolerant', 'fluid_cfd_materials'],
    summary: 'IBM modular multi-chip architecture pairing quantum communication links with gross-code qLDPC memory.',
    endpointUrl: 'https://api.quantum-computing.ibm.com/runtime/jobs',
    pricing: {
      perTaskUsd: 1.5,
      perShotUsd: 0.015,
      per1kShotsUsd: 15.0,
      tokensPer1kShots: 980,
      billingUnitNote: '$0.015/shot (preview) · 980 tok/1k shots',
    },
  },
  {
    id: 'google_milestone3_logical',
    name: 'Google M3 Logical Array (~1,000Q)',
    vendorName: 'Google Quantum AI',
    apiSettlementCompany: 'Google Quantum AI',
    providerId: 'google_quantum',
    backendId: 'google_m3_logical_1000q',
    availability: 'upcoming',
    releaseWindow: '2027 · Milestone 3',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '~1,000Q Distance-15 Long-Lived Logical Tile',
    physicalQubits: 1000,
    logicalQubitsEstimate: 8,
    connectivity: 'Scalable 2D surface-code checkerboard',
    t1Us: 95,
    t2Us: 115,
    twoQubitErrorPct: 0.19,
    gateTimeLabel: '35 ns CZ',
    nativeGates: 'CZ, Magic-State Distill, Lattice Surgery',
    bestDomains: ['qec_fault_tolerant', 'cryptography_factoring', 'metals_catalysis'],
    summary: 'Milestone 3 fault-tolerant array targeting 10⁻⁶ logical error per cycle via real-time lattice surgery.',
    endpointUrl: 'https://quantumai.google/',
    pricing: {
      perTaskUsd: 1.8,
      perShotUsd: 0.019,
      per1kShotsUsd: 19.0,
      tokensPer1kShots: 1250,
      billingUnitNote: '$0.019/shot (preview) · 1,250 tok/1k shots',
    },
  },
  {
    id: 'ionq_tempo_64aq',
    name: 'IonQ Tempo (#AQ 64 / 100+Q)',
    vendorName: 'IonQ Cloud',
    apiSettlementCompany: 'IonQ Inc.',
    providerId: 'ionq',
    backendId: 'ionq.qpu.tempo',
    availability: 'upcoming',
    releaseWindow: '2026–2027 · Early Access',
    hardwareModality: 'trapped_ion',
    meshModality: 'trapped_ion_32q',
    architecture: '100+Q Barium Photonic-Interconnect Ion Chain',
    physicalQubits: 104,
    logicalQubitsEstimate: 14,
    connectivity: 'All-to-All barium optical traps',
    t1Us: 1800,
    t2Us: 1450,
    twoQubitErrorPct: 0.11,
    gateTimeLabel: '75 µs MS',
    nativeGates: 'GPI, GPI2, MS, ZZ',
    bestDomains: ['metals_catalysis', 'battery_chemistry', 'quantum_ml_sampling'],
    summary: '#AQ 64 barium architecture delivering 2^64 algorithmic computational space for chemical kinetics.',
    endpointUrl: 'https://api.ionq.co/v0.3/jobs',
    pricing: {
      perTaskUsd: 1.1,
      perShotUsd: 0.024,
      per1kShotsUsd: 24.0,
      tokensPer1kShots: 1520,
      billingUnitNote: '$0.024/shot (pre-book) · 1,520 tok/1k shots',
    },
  },
  {
    id: 'quera_gemini_3000q',
    name: 'QuEra Gemini FT (3,000Q)',
    vendorName: 'QuEra Computing',
    apiSettlementCompany: 'QuEra Computing',
    providerId: 'quera',
    backendId: 'quera.gemini_3000q',
    availability: 'upcoming',
    releaseWindow: '2027 · Fault-Tolerant',
    hardwareModality: 'neutral_atom',
    meshModality: 'neutral_atom_64q',
    architecture: '3,000Q Zoned Transversal Neutral-Atom Rack',
    physicalQubits: 3000,
    logicalQubitsEstimate: 30,
    connectivity: 'Reconfigurable mobile tweezer zones',
    t1Us: 800,
    t2Us: 540,
    twoQubitErrorPct: 0.25,
    gateTimeLabel: '180 ns Rydberg',
    nativeGates: 'Transversal CNOT, CCZ, Magic T',
    bestDomains: ['qec_fault_tolerant', 'metals_catalysis', 'fluid_cfd_materials', 'cryptography_factoring'],
    summary: '3,000-atom neutral-atom system running transversal logical gates across 30 error-corrected qubits.',
    endpointUrl: 'https://api.quera.com/v1/tasks',
    pricing: {
      perTaskUsd: 1.4,
      perShotUsd: 0.022,
      per1kShotsUsd: 22.0,
      tokensPer1kShots: 1400,
      billingUnitNote: '$0.022/shot (pre-book) · 1,400 tok/1k shots',
    },
  },
  {
    id: 'atom_magne_1200q',
    name: 'Magne 1,200+Q (Atom · MSFT)',
    vendorName: 'Atom Computing · Microsoft',
    apiSettlementCompany: 'QuEra / Atom Computing',
    providerId: 'quera',
    backendId: 'atom_magne_1200q',
    availability: 'upcoming',
    releaseWindow: '2026–2027 · Preview',
    hardwareModality: 'neutral_atom',
    meshModality: 'neutral_atom_64q',
    architecture: '1,200+Q Nuclear-Spin Yb-171 + Azure QEC',
    physicalQubits: 1200,
    logicalQubitsEstimate: 28,
    connectivity: 'All-to-All optical shuttle zones',
    t1Us: 1500,
    t2Us: 980,
    twoQubitErrorPct: 0.2,
    gateTimeLabel: '220 ns Rydberg',
    nativeGates: 'CZ, Transversal Logical, QIR',
    bestDomains: ['metals_catalysis', 'battery_chemistry', 'qec_fault_tolerant'],
    summary: 'Nuclear-spin Ytterbium array co-engineered with logical virtualization for transition-metal active spaces.',
    endpointUrl: 'https://www.quera.com/',
    pricing: {
      perTaskUsd: 1.25,
      perShotUsd: 0.021,
      per1kShotsUsd: 21.0,
      tokensPer1kShots: 1350,
      billingUnitNote: '$0.021/shot (preview) · 1,350 tok/1k shots',
    },
  },
  {
    id: 'rigetti_lyra_336q',
    name: 'Rigetti Lyra (336Q)',
    vendorName: 'Rigetti QCS',
    apiSettlementCompany: 'Rigetti Computing',
    providerId: 'rigetti',
    backendId: 'rigetti_lyra_336q',
    availability: 'upcoming',
    releaseWindow: '2026–2027 · Roadmap',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '336Q 4×84Q Multi-Chip Modular Fabric',
    physicalQubits: 336,
    logicalQubitsEstimate: 8,
    connectivity: 'ABAA tiled inter-chip couplers',
    t1Us: 52,
    t2Us: 44,
    twoQubitErrorPct: 0.35,
    gateTimeLabel: '48 ns iSWAP',
    nativeGates: 'RX, RZ, ISWAP, CZ',
    bestDomains: ['optimization_qaoa', 'fluid_cfd_materials', 'quantum_ml_sampling'],
    summary: 'Four-tile 336Q modular superconducting QPU delivering low-cost wide variational widths.',
    endpointUrl: 'https://qcs.rigetti.com/',
    pricing: {
      perTaskUsd: 0.6,
      perShotUsd: 0.0085,
      per1kShotsUsd: 8.5,
      tokensPer1kShots: 560,
      billingUnitNote: '$0.0085/shot (preview) · 560 tok/1k shots',
    },
  },
  {
    id: 'psiquantum_omega_ft',
    name: 'PsiQuantum Omega (FT Utility)',
    vendorName: 'PsiQuantum',
    apiSettlementCompany: 'PsiQuantum / Xanadu',
    providerId: 'xanadu',
    backendId: 'psiquantum_omega_ft',
    availability: 'upcoming',
    releaseWindow: '2027–2028 · Utility',
    hardwareModality: 'photonic',
    meshModality: 'neutral_atom_64q',
    architecture: 'Silicon Photonic BTO-Switch Fusion Utility',
    physicalQubits: 10000,
    logicalQubitsEstimate: 120,
    connectivity: 'Fiber-optic non-local photonic bus',
    t1Us: 900,
    t2Us: 750,
    twoQubitErrorPct: 0.12,
    gateTimeLabel: '10 ns fusion',
    nativeGates: 'Fusion-Based QEC · Lattice Surgery',
    bestDomains: ['cryptography_factoring', 'battery_chemistry', 'metals_catalysis', 'fluid_cfd_materials'],
    summary: 'Utility-scale fault-tolerant photonic architecture engineered for deep FeMoCo & Shor-scale chemistry.',
    endpointUrl: 'https://www.xanadu.ai/',
    pricing: {
      perTaskUsd: 4.0,
      perShotUsd: 0.042,
      per1kShotsUsd: 42.0,
      tokensPer1kShots: 2600,
      billingUnitNote: '$0.042/shot (utility) · 2,600 tok/1k shots',
    },
  },
  {
    id: 'dwave_advantage3_7000q',
    name: 'Advantage3 (7,000+Q)',
    vendorName: 'D-Wave Leap',
    apiSettlementCompany: 'D-Wave Quantum',
    providerId: 'dwave',
    backendId: 'dwave_advantage3_7000q',
    availability: 'upcoming',
    releaseWindow: '2027 · Roadmap',
    hardwareModality: 'annealing',
    meshModality: 'superconducting_50q',
    architecture: '7,000+Q Multi-Chip High-Coherence Zephyr+',
    physicalQubits: 7000,
    logicalQubitsEstimate: 720,
    connectivity: '24-way multi-chip annealing fabric',
    t1Us: 40,
    t2Us: 30,
    twoQubitErrorPct: 0.35,
    gateTimeLabel: '3 µs anneal',
    nativeGates: 'Multi-Chip Ising / Fast Reverse Anneal',
    bestDomains: ['optimization_qaoa', 'metals_catalysis', 'fluid_cfd_materials'],
    summary: 'Coherently linked multi-chip annealer scaling crystal defect & industrial scheduling graphs to 7,000+ spins.',
    endpointUrl: 'https://cloud.dwavesys.com/',
    pricing: {
      perTaskUsd: 0.3,
      perShotUsd: 0.0022,
      per1kShotsUsd: 2.2,
      tokensPer1kShots: 220,
      billingUnitNote: '$0.0022/read (roadmap) · 220 tok/1k reads',
    },
  },
];

export const QPU_SYSTEM_BY_ID: Record<string, QpuCatalogSystem> = Object.fromEntries(
  QPU_CATALOG_SYSTEMS.map((sys) => [sys.id, sys]),
);

function roundCents(val: number): number {
  return Math.round((Number.isFinite(val) ? val : 0) * 100) / 100;
}

export function getSelectedCatalogSystems(systemIds: string[]): QpuCatalogSystem[] {
  const unique = Array.from(new Set(systemIds));
  const resolved = unique
    .map((id) => QPU_SYSTEM_BY_ID[id])
    .filter((s): s is QpuCatalogSystem => Boolean(s));
  if (resolved.length > 0) return resolved;
  return [
    QPU_SYSTEM_BY_ID['ibm_marrakesh_156q'],
    QPU_SYSTEM_BY_ID['quantinuum_h2_1'],
    QPU_SYSTEM_BY_ID['quera_aquila_256q'],
  ].filter((s): s is QpuCatalogSystem => Boolean(s));
}

export function computeCustomBundlePricing(
  selectedSystemIds: string[],
  shotThousands = 4,
): {
  systems: QpuCatalogSystem[];
  wholesaleQpuApiUsd: number;
  grossUsd: number;
  platformFeeUsd: number;
  qpuApiPayoutUsd: number;
  tokensAmount: number;
} {
  const systems = getSelectedCatalogSystems(selectedSystemIds);
  const safeBlocks = Math.max(1, Math.min(500, Math.round(shotThousands)));
  const wholesaleRaw = systems.reduce(
    (sum, sys) => sum + sys.pricing.perTaskUsd + sys.pricing.per1kShotsUsd * safeBlocks,
    0,
  );
  const grossUsd = roundCents(Math.max(1, wholesaleRaw / (QPU_API_PAYOUT_PCT / 100)));
  const platformFeeUsd = roundCents(grossUsd * (WORKBENCHQ_PLATFORM_FEE_PCT / 100));
  const qpuApiPayoutUsd = roundCents(grossUsd - platformFeeUsd);
  const tokensAmount = Math.max(
    500,
    systems.reduce((sum, sys) => sum + sys.pricing.tokensPer1kShots * safeBlocks, 0),
  );
  return {
    systems,
    wholesaleQpuApiUsd: roundCents(wholesaleRaw),
    grossUsd,
    platformFeeUsd,
    qpuApiPayoutUsd,
    tokensAmount,
  };
}

export function computeRevenueSplitForSystems(
  grossUsd: number,
  totalTokens: number,
  selectedSystemIds: string[],
  configuredProviders?: Set<QpuProviderId> | Record<string, boolean>,
): {
  grossUsd: number;
  platformFeePct: number;
  qpuApiPayoutPct: number;
  platformFeeUsd: number;
  qpuApiPayoutUsd: number;
  providerSplits: QpuProviderSplitShare[];
} {
  const safeGross = roundCents(Math.max(0.01, grossUsd));
  const platformFeeUsd = roundCents(safeGross * (WORKBENCHQ_PLATFORM_FEE_PCT / 100));
  const qpuApiPayoutUsd = roundCents(safeGross - platformFeeUsd);
  const systems = getSelectedCatalogSystems(selectedSystemIds);

  const byCompany = new Map<
    string,
    {
      providerId: QpuProviderId;
      companyName: string;
      systemIds: string[];
      rawWeight: number;
    }
  >();

  for (const sys of systems) {
    const key = `${sys.providerId}::${sys.apiSettlementCompany}`;
    const weight = Math.max(1, sys.pricing.per1kShotsUsd + sys.pricing.perTaskUsd);
    const existing = byCompany.get(key);
    if (existing) {
      existing.systemIds.push(sys.id);
      existing.rawWeight += weight;
    } else {
      byCompany.set(key, {
        providerId: sys.providerId,
        companyName: sys.apiSettlementCompany,
        systemIds: [sys.id],
        rawWeight: weight,
      });
    }
  }

  const entries = Array.from(byCompany.values());
  const totalWeight = entries.reduce((sum, e) => sum + e.rawWeight, 0) || 1;
  const totalPayoutCents = Math.round(qpuApiPayoutUsd * 100);
  let assignedCents = 0;
  let assignedTokens = 0;
  const safeTokens = Math.max(0, Math.round(totalTokens));

  const providerSplits: QpuProviderSplitShare[] = entries.map((entry, idx) => {
    const isLast = idx === entries.length - 1;
    const shareRatio = entry.rawWeight / totalWeight;
    const cents = isLast
      ? Math.max(0, totalPayoutCents - assignedCents)
      : Math.round(totalPayoutCents * shareRatio);
    assignedCents += cents;

    const tokenShare = isLast
      ? Math.max(0, safeTokens - assignedTokens)
      : Math.round(safeTokens * shareRatio);
    assignedTokens += tokenShare;

    const apiConfigured =
      configuredProviders instanceof Set
        ? configuredProviders.has(entry.providerId)
        : Boolean(configuredProviders && configuredProviders[entry.providerId]);

    return {
      providerId: entry.providerId,
      companyName: entry.companyName,
      systemIds: entry.systemIds,
      weightPct: Number((shareRatio * 100).toFixed(1)),
      payoutUsd: cents / 100,
      tokenShare,
      apiConfigured,
    };
  });

  return {
    grossUsd: safeGross,
    platformFeePct: WORKBENCHQ_PLATFORM_FEE_PCT,
    qpuApiPayoutPct: QPU_API_PAYOUT_PCT,
    platformFeeUsd,
    qpuApiPayoutUsd,
    providerSplits,
  };
}

interface DomainRule {
  domain: QpuProblemDomain;
  problemCategory: JepaProblemCategory;
  recommendedAnsatz: string;
  connectivityRequirement: string;
  defaultMaxTwoQubitErrorPct: number;
  recommendedCircuitPresetId: string;
  keywords: string[];
  estimatedQubitsNeeded: number;
  estimatedShotsPerRun: number;
  envelope: {
    epsQ15: number;
    maxDeltaQ15: number;
    maxResyncTicks: number;
    regime: 'local' | 'balanced' | 'chaotic';
  };
  headline: string;
  roleTemplates: string[];
}

const DOMAIN_RULES: DomainRule[] = [
  {
    domain: 'metals_catalysis',
    problemCategory: 'materials_science',
    recommendedAnsatz: 'ADAPT-VQE + Trotterized Fermi-Hubbard QPE',
    connectivityRequirement: 'All-to-All Active Space + 2D Hubbard Lattice',
    defaultMaxTwoQubitErrorPct: 0.25,
    recommendedCircuitPresetId: 'vqe_h2_4q',
    keywords: [
      'metal',
      'metals',
      'materials',
      'material science',
      'alloy',
      'steel',
      'titanium',
      'femoco',
      'cataly',
      'metallurgy',
      'corrosion',
      'fermion',
      'dft',
      'superconductor',
      'hubbard',
      'spin',
      'nickel',
      'cobalt',
      'copper',
      'iron',
      'semiconductor',
      'bandgap',
      'lattice crystal',
    ],
    estimatedQubitsNeeded: 96,
    estimatedShotsPerRun: 4096,
    envelope: { epsQ15: 96, maxDeltaQ15: 2560, maxResyncTicks: 24, regime: 'balanced' },
    headline: 'High-Fidelity Fermionic Active-Space + Lattice Spin Mesh',
    roleTemplates: [
      'Active-space d-orbital VQE / QPE anchor (lowest 2Q error)',
      'Wide Heavy-Hex Trotterized Hubbard time-evolution rack',
      '256-atom magnetic impurity & defect phase-diagram co-processor',
    ],
  },
  {
    domain: 'battery_chemistry',
    problemCategory: 'molecular_simulation',
    recommendedAnsatz: 'UCCSD Variational + Fractional RZZ Molecular Dynamics',
    connectivityRequirement: 'All-to-All Orbital Entanglement + Fractional Couplers',
    defaultMaxTwoQubitErrorPct: 0.2,
    recommendedCircuitPresetId: 'vqe_h2_4q',
    keywords: [
      'battery',
      'lithium',
      'electrolyte',
      'cathode',
      'anode',
      'chemistry',
      'molecule',
      'molecular',
      'simulation',
      'solid-state',
      'protein',
      'drug',
      'docking',
      'vqe',
      'uccsd',
      'electron',
      'orbital',
      'bond',
      'reaction',
      'solvent',
    ],
    estimatedQubitsNeeded: 64,
    estimatedShotsPerRun: 4096,
    envelope: { epsQ15: 80, maxDeltaQ15: 2048, maxResyncTicks: 20, regime: 'balanced' },
    headline: 'Chemical-Accuracy Ion Anchor + Tunable-Coupler Chemistry Mesh',
    roleTemplates: [
      'UCCSD / ADAPT-VQE molecular ground-state solver',
      'Ion transport barrier & fractional RZZ Trotter stepper',
      'Vibronic Franck-Condon photonic/lattice verifier',
    ],
  },
  {
    domain: 'optimization_qaoa',
    problemCategory: 'optimization',
    recommendedAnsatz: 'QUBO Warm-Start + 2-Layer QAOA & Rydberg MIS',
    connectivityRequirement: 'High-Degree Graph Embedding + Rydberg Blockade',
    defaultMaxTwoQubitErrorPct: 0.75,
    recommendedCircuitPresetId: 'qaoa_maxcut_6q',
    keywords: [
      'optim',
      'optimization',
      'qaoa',
      'qubo',
      'maxcut',
      'routing',
      'schedule',
      'scheduling',
      'logistics',
      'supply chain',
      'portfolio',
      'finance',
      'graph',
      'combinatorial',
      'tsp',
      'vehicle',
      'knapsack',
      'anneal',
    ],
    estimatedQubitsNeeded: 256,
    estimatedShotsPerRun: 2048,
    envelope: { epsQ15: 256, maxDeltaQ15: 6144, maxResyncTicks: 48, regime: 'balanced' },
    headline: 'High-Throughput Hybrid Annealer + Gate QAOA Cloud Mesh',
    roleTemplates: [
      '4,400Q+ QUBO pre-conditioning & warm-start spin sampler',
      '256Q MIS / Rydberg graph-embedding variational layer',
      'Fast gate-based QAOA mixer & ZNE mitigation validator',
    ],
  },
  {
    domain: 'qec_fault_tolerant',
    problemCategory: 'qec_research',
    recommendedAnsatz: 'Distance-d Rotated Surface Code + Real-Time Syndrome Decoding',
    connectivityRequirement: '2D Nearest-Neighbor Lattice + Mid-Circuit Reset',
    defaultMaxTwoQubitErrorPct: 0.3,
    recommendedCircuitPresetId: 'surface_d3_8q',
    keywords: [
      'qec',
      'surface code',
      'error correction',
      'logical qubit',
      'fault',
      'syndrome',
      'mwpm',
      'ldpc',
      'threshold',
      'magic state',
      'decoder',
    ],
    estimatedQubitsNeeded: 105,
    estimatedShotsPerRun: 8192,
    envelope: { epsQ15: 64, maxDeltaQ15: 2048, maxResyncTicks: 16, regime: 'local' },
    headline: 'Below-Threshold Surface-Code & Transversal Logical Mesh',
    roleTemplates: [
      'Fast 40 ns surface-code syndrome extraction rack',
      'All-to-all mid-circuit reset & logical state preparation',
      'Real-time Heavy-Hex / multi-chip parity cross-check node',
    ],
  },
  {
    domain: 'cryptography_factoring',
    problemCategory: 'general_quantum',
    recommendedAnsatz: 'Modular Exponentiation QFT + Logical Syndrome Verification',
    connectivityRequirement: 'All-to-All Arithmetic Bus',
    defaultMaxTwoQubitErrorPct: 0.15,
    recommendedCircuitPresetId: 'grover_oracle_5q',
    keywords: [
      'shor',
      'rsa',
      'factor',
      'crypto',
      'post-quantum',
      'pqc',
      'elliptic',
      'ecdsa',
      'arithmetic',
      'modular',
      'grover',
    ],
    estimatedQubitsNeeded: 120,
    estimatedShotsPerRun: 2048,
    envelope: { epsQ15: 64, maxDeltaQ15: 1536, maxResyncTicks: 12, regime: 'local' },
    headline: 'Deep-Circuit All-to-All Arithmetic + Fault-Tolerant Mesh',
    roleTemplates: [
      'All-to-all modular exponentiation register (ultra-low 2Q err)',
      'Logical syndrome-protected QFT readout co-processor',
      'Transversal magic-state / deep-fault verification tier',
    ],
  },
  {
    domain: 'fluid_cfd_materials',
    problemCategory: 'materials_science',
    recommendedAnsatz: 'Variational Lattice-Boltzmann PDE + Chebyshev Stress Solver',
    connectivityRequirement: 'Wide 2D / Heavy-Hex Stencil Connectivity',
    defaultMaxTwoQubitErrorPct: 0.45,
    recommendedCircuitPresetId: 'ghz_entangle_6q',
    keywords: [
      'cfd',
      'fluid',
      'navier',
      'turbulence',
      'aerospace',
      'pde',
      'finite element',
      'thermal',
      'stress',
      'plasma',
      'fusion',
      'weather',
    ],
    estimatedQubitsNeeded: 156,
    estimatedShotsPerRun: 4096,
    envelope: { epsQ15: 192, maxDeltaQ15: 4608, maxResyncTicks: 32, regime: 'chaotic' },
    headline: 'Wide-Width Lattice PDE & Hydrodynamic Boundary Mesh',
    roleTemplates: [
      '156Q wide-lattice Chebyshev PDE timestepper',
      'Programmable 2D geometry boundary-condition embedder',
      'Low-cost parallel variational residual evaluator',
    ],
  },
  {
    domain: 'quantum_ml_sampling',
    problemCategory: 'general_quantum',
    recommendedAnsatz: 'Photonic Gaussian Boson Sampling + Variational Kernel Circuit',
    connectivityRequirement: 'High-Mode Interference + Entangling Classifier',
    defaultMaxTwoQubitErrorPct: 0.5,
    recommendedCircuitPresetId: 'ghz_entangle_6q',
    keywords: [
      'ml',
      'ai',
      'kernel',
      'neural',
      'sampling',
      'boson',
      'generative',
      'boltzmann',
      'qgan',
      'embedding',
      'feature',
    ],
    estimatedQubitsNeeded: 84,
    estimatedShotsPerRun: 4096,
    envelope: { epsQ15: 160, maxDeltaQ15: 4096, maxResyncTicks: 32, regime: 'balanced' },
    headline: 'Photonic + Trapped-Ion Quantum Kernel & Sampling Mesh',
    roleTemplates: [
      '216-mode photonic / interference kernel feature mapper',
      'High-entanglement all-to-all variational classifier anchor',
      'Fast superconducting batch sampling co-processor',
    ],
  },
];

function scoreSystemForProblem(
  sys: QpuCatalogSystem,
  domain: QpuProblemDomain,
  normalizedQuery: string,
  preferLowCost: boolean,
  preferMaxFidelity: boolean,
  maxErrorCeilingPct: number,
  requestedMinQubits: number,
): number {
  let score = 42;
  if (sys.bestDomains.includes(domain)) {
    const rankIdx = sys.bestDomains.indexOf(domain);
    score += 36 - rankIdx * 6;
  }
  // Fidelity & coherence contribution
  const fidelityBonus = Math.max(0, 22 - sys.twoQubitErrorPct * 28);
  score += fidelityBonus;

  if (sys.twoQubitErrorPct <= maxErrorCeilingPct) {
    score += 10;
  } else {
    score -= Math.min(18, Math.round((sys.twoQubitErrorPct - maxErrorCeilingPct) * 20));
  }

  if (sys.physicalQubits >= requestedMinQubits) {
    score += 6;
  }

  // Connectivity & qubit count fit
  if (
    (domain === 'metals_catalysis' ||
      domain === 'battery_chemistry' ||
      domain === 'cryptography_factoring') &&
    sys.hardwareModality === 'trapped_ion'
  ) {
    score += 14;
  }
  if (domain === 'metals_catalysis' && sys.hardwareModality === 'neutral_atom') {
    score += 11;
  }
  if (
    domain === 'optimization_qaoa' &&
    (sys.hardwareModality === 'annealing' || sys.hardwareModality === 'neutral_atom')
  ) {
    score += 14;
  }
  if (domain === 'qec_fault_tolerant' && sys.logicalQubitsEstimate >= 4) {
    score += 12;
  }
  if (domain === 'quantum_ml_sampling' && sys.hardwareModality === 'photonic') {
    score += 12;
  }

  // Cost / speed preference
  if (preferLowCost) {
    score += Math.max(0, 24 - sys.pricing.per1kShotsUsd * 0.9);
  }
  if (preferMaxFidelity) {
    score += Math.max(0, 26 - sys.twoQubitErrorPct * 42);
  }

  // Direct mention of vendor or system name in prompt
  const needleWords = [
    sys.name.toLowerCase(),
    sys.vendorName.toLowerCase(),
    sys.hardwareModality.replace('_', ' '),
  ];
  for (const needle of needleWords) {
    if (normalizedQuery.includes(needle)) score += 22;
  }

  // Slight live availability preference unless user asked for roadmap/upcoming
  if (sys.availability === 'available_now') {
    score += 6;
  }

  return Math.min(99, Math.max(25, Math.round(score)));
}

export function solveJepaProblemToMesh(
  rawQuery: string,
  options?: {
    includeUpcoming?: boolean;
    maxNodes?: number;
    configuredProviders?: Set<QpuProviderId> | Record<string, boolean>;
    refinement?: JepaRefinementMode;
  },
): JepaMeshRecommendation {
  const query = rawQuery.trim() || PROBLEM_PRESET_PROMPTS[0].prompt;
  const q = query.toLowerCase();
  const refinement: JepaRefinementMode = options?.refinement ?? 'balanced';

  const promptRequestsUpcoming = /\b(upcoming|future|2027|2028|roadmap|fault-tolerant|1000|3000|helios|kookaburra|lyra|omega|magne)\b/.test(
    q,
  );
  const promptRequestsLiveOnly = /\b(live only|available now|today|production only|no upcoming)\b/.test(q);

  let wantsUpcoming = options?.includeUpcoming ?? promptRequestsUpcoming;
  if (refinement === 'live_only' || promptRequestsLiveOnly) {
    wantsUpcoming = false;
  } else if (refinement === 'include_upcoming') {
    wantsUpcoming = true;
  }

  const preferLowCost =
    refinement === 'lower_cost' ||
    /\b(cheap|budget|low cost|lower cost|cheaper|affordable|reduce cost|fastest|throughput|save)\b/.test(
      q,
    );
  const preferMaxFidelity =
    refinement === 'max_fidelity' ||
    /\b(accurate|accuracy|fidelity|exact|precision|lowest error|low error|metals|femoco|cataly|chemical accuracy)\b/.test(
      q,
    );

  const maxNodes = Math.max(2, Math.min(5, options?.maxNodes ?? 3));

  // Detect best problem domain by keyword weight
  let matchedRule = DOMAIN_RULES[0];
  let bestKeywordHits = -1;
  const matchedKeywords: string[] = [];
  for (const rule of DOMAIN_RULES) {
    let hits = 0;
    const ruleMatches: string[] = [];
    for (const kw of rule.keywords) {
      if (q.includes(kw)) {
        hits += kw.includes(' ') ? 3 : 2;
        ruleMatches.push(kw);
      }
    }
    if (hits > bestKeywordHits) {
      bestKeywordHits = hits;
      matchedRule = rule;
      matchedKeywords.length = 0;
      matchedKeywords.push(...ruleMatches.slice(0, 4));
    }
  }

  // Parse explicit qubit or error constraints from user prompt if provided
  const qubitMatch = q.match(/(\d{2,4})\s*(?:\+?\s*)?(?:qubits?|nodes?|variables?|spins?|q\b)/i);
  const parsedQubits = qubitMatch ? Math.min(4096, Math.max(16, Number(qubitMatch[1]))) : null;
  const estimatedQubitsNeeded = parsedQubits ?? matchedRule.estimatedQubitsNeeded;

  const errorMatch = q.match(/(?:under|below|<|<=|max)\s*(0?\.\d+)\s*%/i);
  const parsedMaxError = errorMatch ? Math.max(0.05, Math.min(2.0, Number(errorMatch[1]))) : null;
  const maxTwoQubitErrorPct =
    parsedMaxError ??
    (preferMaxFidelity
      ? Math.max(0.1, Number((matchedRule.defaultMaxTwoQubitErrorPct * 0.75).toFixed(2)))
      : matchedRule.defaultMaxTwoQubitErrorPct);

  const candidatePool = QPU_CATALOG_SYSTEMS.filter(
    (sys) => wantsUpcoming || sys.availability === 'available_now',
  );

  const scored = candidatePool
    .map((sys) => ({
      sys,
      score: scoreSystemForProblem(
        sys,
        matchedRule.domain,
        q,
        preferLowCost,
        preferMaxFidelity,
        maxTwoQubitErrorPct,
        estimatedQubitsNeeded,
      ),
    }))
    .sort((a, b) => b.score - a.score);

  // Pick diverse vendors/modalities so JEPA builds a genuinely complementary heterogeneous cloud mesh
  const picked: Array<{ sys: QpuCatalogSystem; score: number }> = [];
  const usedVendors = new Set<string>();
  const usedModalities = new Set<QpuHardwareModality>();

  for (const item of scored) {
    if (picked.length >= maxNodes) break;
    if (
      !usedVendors.has(item.sys.vendorName) &&
      (!usedModalities.has(item.sys.hardwareModality) || picked.length >= 2)
    ) {
      picked.push(item);
      usedVendors.add(item.sys.vendorName);
      usedModalities.add(item.sys.hardwareModality);
    }
  }
  for (const item of scored) {
    if (picked.length >= maxNodes) break;
    if (!picked.some((p) => p.sys.id === item.sys.id)) {
      picked.push(item);
    }
  }

  const weightShares = picked.length === 3 ? [45, 35, 20] : picked.length === 2 ? [60, 40] : [100];
  const systemRoles: JepaMeshSystemRole[] = picked.map((p, idx) => ({
    systemId: p.sys.id,
    role: matchedRule.roleTemplates[idx] ?? 'Hybrid residual co-processor',
    shotSharePct: weightShares[idx] ?? Math.round(100 / picked.length),
    fitScore: p.score,
  }));

  const adjustedShotsPerRun = preferLowCost
    ? Math.max(1024, Math.round(matchedRule.estimatedShotsPerRun * 0.5))
    : matchedRule.estimatedShotsPerRun;
  const shotBlocks = Math.max(1, Math.round(adjustedShotsPerRun / 1000));
  let estimatedTokensPerRun = 0;
  let wholesaleUsd = 0;
  for (let i = 0; i < picked.length; i++) {
    const sys = picked[i].sys;
    const share = (systemRoles[i]?.shotSharePct ?? 33) / 100;
    const nodeShotsK = Math.max(0.5, shotBlocks * share);
    estimatedTokensPerRun += Math.round(sys.pricing.tokensPer1kShots * nodeShotsK);
    wholesaleUsd += sys.pricing.perTaskUsd + sys.pricing.per1kShotsUsd * nodeShotsK;
  }

  const estimatedGrossUsdPerRun = roundCents(
    Math.max(0.5, wholesaleUsd / (QPU_API_PAYOUT_PCT / 100)),
  );
  const platformCut25Usd = roundCents(estimatedGrossUsdPerRun * (WORKBENCHQ_PLATFORM_FEE_PCT / 100));
  const qpuApiPayout75Usd = roundCents(estimatedGrossUsdPerRun - platformCut25Usd);

  const recommendedIds = picked.map((p) => p.sys.id);
  const totalQubitsPooled = picked.reduce((acc, p) => acc + p.sys.physicalQubits, 0);
  const avgErr = (
    picked.reduce((acc, p) => acc + p.sys.twoQubitErrorPct, 0) / Math.max(1, picked.length)
  ).toFixed(2);

  const envelopeSuggestion = preferMaxFidelity
    ? {
        ...matchedRule.envelope,
        epsQ15: Math.max(48, Math.round(matchedRule.envelope.epsQ15 * 0.75)),
        maxResyncTicks: Math.max(12, Math.round(matchedRule.envelope.maxResyncTicks * 0.75)),
      }
    : preferLowCost
      ? {
          ...matchedRule.envelope,
          epsQ15: Math.min(384, Math.round(matchedRule.envelope.epsQ15 * 1.25)),
        }
      : matchedRule.envelope;

  const objectiveLabel =
    refinement === 'lower_cost'
      ? 'Cost-Minimized Routing'
      : refinement === 'max_fidelity'
        ? 'Max-Fidelity Calibration'
        : refinement === 'live_only'
          ? 'Live Production APIs Only'
          : refinement === 'include_upcoming'
            ? 'Live + 2027 Roadmap Fleet'
            : 'Balanced Fidelity / Spend';

  const constraintNotes: string[] = [
    `Focus: ${JEPA_CATEGORY_LABELS[matchedRule.problemCategory]} (${matchedKeywords.length > 0 ? matchedKeywords.join(', ') : matchedRule.domain})`,
    `Target Width: ${estimatedQubitsNeeded}Q min (${totalQubitsPooled.toLocaleString('en-US')}Q pooled across ${picked.length} QPUs)`,
    `2Q Error Ceiling: <=${maxTwoQubitErrorPct.toFixed(2)}% (Mesh avg ${avgErr}%)`,
    `Mode: ${objectiveLabel} · ${wantsUpcoming ? 'Live + Roadmap QPUs' : 'Live GA QPUs Only'}`,
  ];

  const reasoning = [
    `JEPA problem analysis mapped "${query.slice(0, 84)}${query.length > 84 ? '…' : ''}" to ${JEPA_CATEGORY_LABELS[matchedRule.problemCategory]} using ${matchedRule.recommendedAnsatz}.`,
    `Selected ${picked.length} complementary QPUs (${totalQubitsPooled.toLocaleString('en-US')} pooled qubits, avg 2Q error ${avgErr}%): ${picked.map((p) => `${p.sys.vendorName} ${p.sys.name}`).join(' + ')}.`,
    `GateEnvelope calibrated at eps=${envelopeSuggestion.epsQ15} Q15 to suppress redundant shots before settling ${QPU_API_PAYOUT_PCT}% directly to hardware API providers (${WORKBENCHQ_PLATFORM_FEE_PCT}% WorkBenchQ platform cut).`,
  ].join(' ');

  return {
    query,
    matchedDomain: matchedRule.domain,
    domainLabel: QPU_DOMAIN_LABELS[matchedRule.domain],
    problemCategory: matchedRule.problemCategory,
    problemCategoryLabel: JEPA_CATEGORY_LABELS[matchedRule.problemCategory],
    recommendedAnsatz: matchedRule.recommendedAnsatz,
    connectivityRequirement: matchedRule.connectivityRequirement,
    maxTwoQubitErrorPct,
    recommendedCircuitPresetId: matchedRule.recommendedCircuitPresetId,
    optimizationObjective: refinement,
    constraintNotes,
    headline: matchedRule.headline,
    reasoning,
    recommendedSystemIds: recommendedIds,
    systemRoles,
    estimatedQubitsNeeded,
    estimatedShotsPerRun: adjustedShotsPerRun,
    estimatedTokensPerRun: Math.max(250, estimatedTokensPerRun),
    estimatedGrossUsdPerRun,
    platformCut25Usd,
    qpuApiPayout75Usd,
    q15EnvelopeSuggestion: envelopeSuggestion,
  };
}

export function buildFleetNodesFromCatalogSelection(
  systemIds: string[],
  ownerId: string,
  operatorName: string,
  windowHash = '51545345314d565a',
): ConnectedQpuNode[] {
  const systems = getSelectedCatalogSystems(systemIds);
  return systems.map((sys, idx) => ({
    id: `qpu_mesh_${sys.id}_${idx}`,
    ownerId,
    operatorName,
    providerId: sys.providerId,
    providerName: sys.vendorName,
    backendId: sys.backendId,
    modality: sys.meshModality,
    transportMode: 'browser_webgpu',
    endpointUrl: sys.endpointUrl,
    qubitCapacity: sys.physicalQubits,
    status: 'synced',
    wgpuVerified: true,
    measuredGpuUs: 120 + idx * 18,
    t1Us: sys.t1Us,
    gateErr2Q: Number((sys.twoQubitErrorPct / 100).toFixed(5)),
    shotsAllocated: 512,
    shotsSavedByWgpu: 3584,
    lastWindowHash: windowHash,
    lastHeartbeatMs: Date.now(),
  }));
}
