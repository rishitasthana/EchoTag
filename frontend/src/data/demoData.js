/**
 * EchoTag — Stitch Studio Intelligence Curated Demo Datasets
 * High-fidelity sessions matching Google Stitch designs
 */

export const DEMO_SESSIONS = {
  'demo-1': {
    job_id: 'demo-1',
    filename: 'Autonomous AI Agents & Memory Architecture.mp3',
    title: 'Autonomous AI Agents & Memory Architecture',
    subtitle: 'Stanford AI Lab • Dr. Aris Thorne & Maya Lin',
    category: 'Podcasts & Tech',
    duration: 3252, // 54m 12s
    upload_time: '2026-11-17T18:30:00Z',
    status: 'done',
    cover_art: 'https://lh3.googleusercontent.com/aida-public/AB6AXuD5_dv4dPsWlewrfghDSXEmHUi5ncesHgAoDyszhlpVnUUl_qtpKLIURLiP-ddPLxkkrv9NWwBoJPIkn68iw1LYCmUYqZQnOIjpOLmISYjGfxwGnFvUuFPc_4xuG050U5U7iSHeno86VHjkWMitqrr9pYnL6a2i4PvODaKfcZ1YAx5N3u-9z6lffBHz2lPi3vbvSaXdsOrGgS7vk3jdJL0oJpvhlVirkEQVYTb5jQ',
    summary: 'An architectural breakdown of recursive context memory in LLM-driven autonomous systems. Dr. Thorne details latency penalties of naive context stuffing, while Maya Lin presents hierarchical vector clustering with graph episodic recall for persistent multi-agent workflows.',
    model_version: 'Whisper Large-v3 • DistilBART CNN',
    sample_rate: '16kHz Mono (ASR Normalized)',
    speakers_count: 3,
    speakers: ['Dr. Aris Thorne', 'Maya Lin', 'Audience Q&A'],
    chapters: [
      {
        index: 0,
        title: 'Introduction to Agentic Loops & ReAct Framework',
        start_time: 0,
        end_time: 340,
        summary: 'Foundational overview of autonomous action loops, thought-action-observation patterns, and prompt engineering limits.',
        speaker: 'Dr. Aris Thorne',
        density_score: 94
      },
      {
        index: 1,
        title: 'Short-term vs. Long-term Vector Memory Stores',
        start_time: 340,
        end_time: 855,
        summary: 'Analyzing the retrieval breakdown beyond 8k tokens and comparing hierarchical vector clustering against flat embeddings.',
        speaker: 'Maya Lin & Dr. Thorne',
        density_score: 98
      },
      {
        index: 2,
        title: 'Tool Execution & Autonomous Error Recovery',
        start_time: 855,
        end_time: 1350,
        summary: 'Self-healing execution pipelines, fallback schemas, and preventing infinite tool-calling loops in agentic workers.',
        speaker: 'Dr. Aris Thorne',
        density_score: 89
      },
      {
        index: 3,
        title: 'Episodic Knowledge Graphs & Causal Modeling',
        start_time: 1350,
        end_time: 1970,
        summary: 'Connecting semantic embeddings to Neo4j-style knowledge graphs to maintain causal relationships across user sessions.',
        speaker: 'Maya Lin',
        density_score: 96
      },
      {
        index: 4,
        title: 'Multi-Agent Consensus & Leader Election',
        start_time: 1970,
        end_time: 2470,
        summary: 'Distributed consensus algorithms, agent voting protocols, and handling hallucinated conflict resolution.',
        speaker: 'All 3 Speakers',
        density_score: 91
      },
      {
        index: 5,
        title: 'Safety Sandboxing & Latency Budgeting',
        start_time: 2470,
        end_time: 2885,
        summary: 'Containerized tool isolation, budget gating, and real-time inference streaming optimizations.',
        speaker: 'Dr. Aris Thorne',
        density_score: 87
      },
      {
        index: 6,
        title: 'Future Outlook: Neuro-Symbolic Agent Architectures',
        start_time: 2885,
        end_time: 3252,
        summary: 'Synthesis of neuro-symbolic reasoning with transformer backbones for deterministic multi-day workflows.',
        speaker: 'Maya Lin',
        density_score: 95
      }
    ],
    transcript: [
      {
        start: 0,
        end: 18.5,
        speaker: 'Dr. Aris Thorne',
        speaker_id: 'AT',
        speaker_tag: 'Speaker 1',
        text: 'Welcome everyone to the Stanford AI Systems symposium. Today, we are breaking down why current autonomous agent memory paradigms shatter once tasks scale across multi-hour horizons.'
      },
      {
        start: 18.5,
        end: 42.0,
        speaker: 'Dr. Aris Thorne',
        speaker_id: 'AT',
        speaker_tag: 'Speaker 1',
        text: 'When developers build LLM-driven agents using standard ReAct loops, the standard instinct is simply to append prior conversation history into the prompt context window.'
      },
      {
        start: 42.0,
        end: 78.4,
        speaker: 'Dr. Aris Thorne',
        speaker_id: 'AT',
        speaker_tag: 'Speaker 1',
        text: 'When designing memory for autonomous agents, naive context stuffing fails after 8k tokens. The latency spikes exponentially and the agent suffers from extreme primacy and recency bias.'
      },
      {
        start: 78.4,
        end: 114.2,
        speaker: 'Maya Lin',
        speaker_id: 'ML',
        speaker_tag: 'Speaker 2',
        key_concept: 'Hierarchical Embeddings',
        text: 'Exactly. That is where hierarchical retrieval systems step in to synthesize long-term episodic recall. By clustering embeddings hierarchically, the agent can query semantic summaries before retrieving raw conversational turns.'
      },
      {
        start: 114.2,
        end: 152.0,
        speaker: 'Dr. Aris Thorne',
        speaker_id: 'AT',
        speaker_tag: 'Speaker 1',
        text: 'Precisely, and vector databases provide the index layer, but graph networks connect entity dependencies so the agent knows causal relations across multiple user sessions.'
      },
      {
        start: 152.0,
        end: 196.5,
        speaker: 'Maya Lin',
        speaker_id: 'ML',
        speaker_tag: 'Speaker 2',
        text: 'If an agent modifies a database schema in turn two, by turn twenty it must understand the ripple effects on dependent APIs rather than just matching semantic similarity.'
      },
      {
        start: 196.5,
        end: 240.0,
        speaker: 'Dr. Aris Thorne',
        speaker_id: 'AT',
        speaker_tag: 'Speaker 1',
        text: 'In our benchmarks with EchoTag distillation models, we demonstrated a 74% reduction in token consumption by utilizing structured semantic chapter checkpoints instead of raw token streaming.'
      },
      {
        start: 240.0,
        end: 295.0,
        speaker: 'Maya Lin',
        speaker_id: 'ML',
        speaker_tag: 'Speaker 2',
        text: 'The takeaway is clear: autonomous agents require hierarchical abstractions, deterministic checkpointing, and dynamic contextual gating to reliably operate in production environments.'
      }
    ],
    action_items: [
      {
        id: 'act-1',
        task: 'Benchmark hierarchical clustering latency against flat vector index across 50k tokens',
        owner: 'Dr. Aris Thorne',
        completed: true
      },
      {
        id: 'act-2',
        task: 'Implement causal graph linkage for entity tracking in episodic memory store',
        owner: 'Maya Lin',
        completed: false
      },
      {
        id: 'act-3',
        task: 'Add timeout circuit-breakers for third-party tool execution APIs',
        owner: 'Systems Team',
        completed: false
      },
      {
        id: 'act-4',
        task: 'Run safety sandbox penetration tests on code execution agent environment',
        owner: 'Security Audit',
        completed: false
      }
    ],
    highlight_clip: {
      start_time: 78.4,
      end_time: 152.0,
      title: 'Hierarchical Memory Architecture Breakdown'
    }
  },

  'demo-2': {
    job_id: 'demo-2',
    filename: 'State Space Models & Mamba Architecture.mp3',
    title: 'State Space Models & Mamba Architecture',
    subtitle: 'AI Frontiers #88 • Albert Gu & Tri Dao',
    category: 'Deep Learning',
    duration: 2300,
    upload_time: '2026-11-16T14:15:00Z',
    status: 'done',
    cover_art: 'https://lh3.googleusercontent.com/aida-public/AB6AXuAyHVcUjjbPSXRhhJXafp2hWma0yJxq19h3H3IlCfcdrgOZIObeN03eEUgX6srtljvCLOcWIEF5kXNZJ5zu2QPDoxUnW79XhJm9y7fznt1qlLVGYsl3GQez06aU29rMIzwrq0JlEJ7xOSXi1wzt61vVLzuzBrnHG_FW7wq74JYA0Zl45bjI1_kv7T_WkFJ1Gc5k2QHB3U6N0Pk_xvNoiv7t0badRQUdrC-x3NuB2w',
    summary: 'A deep exploration of linear-time sequence modeling, selective state spaces (Mamba), and why selective SSMs achieve transformer-grade performance with sub-quadratic inference speed on million-token contexts.',
    model_version: 'Whisper Large-v3 • DistilBART CNN',
    sample_rate: '16kHz Mono (ASR Normalized)',
    speakers_count: 2,
    speakers: ['Albert Gu', 'Tri Dao'],
    chapters: [
      { index: 0, title: 'The Quadratic Bottleneck of Standard Attention', start_time: 0, end_time: 420, summary: 'Why self-attention scales O(N^2) in memory and compute during autoregressive generation.', speaker: 'Albert Gu', density_score: 92 },
      { index: 1, title: 'Continuous State Space Foundations & S4', start_time: 420, end_time: 980, summary: 'Mathematical origins of structured state space sequence models and discretization techniques.', speaker: 'Tri Dao', density_score: 95 },
      { index: 2, title: 'Selective SSMs: Hardware-Aware Scan Algorithms', start_time: 980, end_time: 1540, summary: 'Designing fused kernel scans that exploit GPU SRAM hierarchy for 5x training acceleration.', speaker: 'Tri Dao', density_score: 99 },
      { index: 3, title: 'Long-Context Synthetic Reasoning Benchmarks', start_time: 1540, end_time: 1960, summary: 'Evaluation on induction heads, associative recall, and million-token needle-in-a-haystack tasks.', speaker: 'Albert Gu', density_score: 91 },
      { index: 4, title: 'Hybrid Architectures & Future Horizon', start_time: 1960, end_time: 2300, summary: 'Combining Mamba blocks with sparse attention layers for multimodal robotics and speech.', speaker: 'Both Speakers', density_score: 88 }
    ],
    transcript: [
      { start: 0, end: 32.0, speaker: 'Albert Gu', speaker_id: 'AG', speaker_tag: 'Speaker 1', text: 'Transformers have powered the LLM revolution, but the quadratic scaling of KV cache memory makes real-time multi-hour audio processing prohibitively expensive.' },
      { start: 32.0, end: 75.0, speaker: 'Tri Dao', speaker_id: 'TD', speaker_tag: 'Speaker 2', text: 'With Mamba, we introduced a selective mechanism that allows the model to compress irrelevant tokens while retaining critical state across continuous streams.' }
    ],
    action_items: [
      { id: 'act-21', task: 'Implement selective SSM scan layer in Triton for PyTorch 2.4', owner: 'Kernel Team', completed: true },
      { id: 'act-22', task: 'Benchmark audio token throughput against standard Conformer models', owner: 'Audio ASR', completed: false }
    ],
    highlight_clip: {
      start_time: 32.0,
      end_time: 75.0,
      title: 'Selective SSM vs Transformer KV Cache'
    }
  },

  'demo-3': {
    job_id: 'demo-3',
    filename: 'TechCrunch Founder Pitch & Strategy.mp3',
    title: 'TechCrunch Founder Pitch & Strategy',
    subtitle: 'Demo Day Series A Prep • 2 speaker turns',
    category: 'Strategy & Pitch',
    duration: 2052, // 34m 12s
    upload_time: '2026-11-17T12:00:00Z',
    status: 'done',
    cover_art: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBEBiiuaICUKwh5LcT2ZeZ6eTUkhKEPl6vx4zRQ9-vUQQDO7XSW6EZ8BIACwRRPFKsKCM6mgQJJOblNJkLNVUw9UvOSTxMKuSY24uITsoZ_6awlcGH09EHn62su5-mIvypAjiZ-AHUqisV3gbzkCQEBI4AwxbYq49iJa1jzJFKVh6CfSU4vJo3T61nmDVZkh3109Ky2VD84tuok4YvRHpLRNR7QgAL0cPJvFL5_Sg',
    summary: 'Executive pitch deck walkthrough for AI infrastructure Series A financing. Focus on gross margins, enterprise acoustic pipeline adoption, and customer retention metrics.',
    model_version: 'Whisper Medium • DistilBART CNN',
    sample_rate: '16kHz Mono (ASR Normalized)',
    speakers_count: 2,
    speakers: ['Elena Rostova', 'David Vance'],
    chapters: [
      { index: 0, title: 'Problem Definition: Enterprise Audio Blindspots', start_time: 0, end_time: 360, summary: 'Why 85% of corporate meeting and voice intelligence is lost after calls conclude.', speaker: 'Elena Rostova', density_score: 90 },
      { index: 1, title: 'EchoTag Proprietary Acoustic Pipeline', start_time: 360, end_time: 920, summary: 'Sub-second streaming chaptering and automatic action item assignment.', speaker: 'Elena Rostova', density_score: 95 },
      { index: 2, title: 'Unit Economics & Market Expansion', start_time: 920, end_time: 1500, summary: 'Gross margin profile at 82% with local quantized edge inference options.', speaker: 'David Vance', density_score: 92 },
      { index: 3, title: 'Series A Milestone Projections', start_time: 1500, end_time: 2052, summary: 'ARR trajectory towards $12M and strategic partnerships.', speaker: 'Both', density_score: 89 }
    ],
    transcript: [
      { start: 0, end: 25.0, speaker: 'Elena Rostova', speaker_id: 'ER', speaker_tag: 'Founder', text: 'Every day enterprises produce millions of minutes of voice recordings, yet less than 2% are searchable or actionable.' },
      { start: 25.0, end: 60.0, speaker: 'David Vance', speaker_id: 'DV', speaker_tag: 'Lead Partner', text: 'What makes your chaptering engine fundamentally more accurate than generic transcription models?' }
    ],
    action_items: [
      { id: 'act-31', task: 'Finalize cohort retention slide for partner meeting', owner: 'Elena Rostova', completed: true },
      { id: 'act-32', task: 'Send updated data room permissions to lead investors', owner: 'Legal', completed: true }
    ],
    highlight_clip: {
      start_time: 0,
      end_time: 60.0,
      title: 'Enterprise Audio Market Opportunity'
    }
  }
}

export const FEATURED_EXPLORE_ITEMS = [
  DEMO_SESSIONS['demo-1'],
  DEMO_SESSIONS['demo-2'],
  DEMO_SESSIONS['demo-3'],
  {
    job_id: 'demo-4',
    title: 'The Neuroscience of Deep Focus',
    subtitle: 'Huberman Lab • Dr. Andrew Huberman',
    category: 'Lectures',
    duration: 3300, // 55m
    upload_time: '2026-11-15T10:00:00Z',
    status: 'done',
    cover_art: 'https://lh3.googleusercontent.com/aida-public/AB6AXuDD5f3NiiI-3E-JM3GLyKFiz_Y-XvLDZjCCr5suabqJhQz9PHSmHjfJZiDIxNK4AsZ2nMSjFd5oPIzfJnmwvnGo1lskQ_F7pm0nVPV026uXFS1QIASKTBHj9vwAgUZDEFBJfaYEMNQMlHpLi4CQ12CSzVeQhM-iljgoJmWCCIKC5COgMToU1RoWaq7xHHcLFfOJ7eCzsOdDkqod_SEjM7FiEgHzG4bT32h44gSxwg',
    summary: 'Dopamine dynamics, visual fixation techniques, and binaural audio pacing to optimize 90-minute ultradian deep work cycles.',
    speakers_count: 1,
    speakers: ['Dr. Andrew Huberman'],
    chapters: [
      { index: 0, title: 'Ultradian Rhythms & 90-Minute Focus Blocks', start_time: 0, end_time: 600, summary: 'Biological underpinnings of cognitive stamina.', speaker: 'Dr. Huberman', density_score: 93 },
      { index: 1, title: 'Visual Fixation & Attention Gating', start_time: 600, end_time: 1400, summary: 'Where you look determines mental alertness.', speaker: 'Dr. Huberman', density_score: 97 }
    ]
  },
  {
    job_id: 'demo-5',
    title: 'Distributed Systems & Paxos Consensus',
    subtitle: 'MIT 6.824 Graduate Lecture • Prof. Robert Morris',
    category: 'Lectures',
    duration: 4360, // 1h 12m
    upload_time: '2026-11-14T09:00:00Z',
    status: 'done',
    cover_art: 'https://lh3.googleusercontent.com/aida-public/AB6AXuDP45tJqR-1RyVB6K96P2tdaDmhEGXg4Pm4FjKp0tPbCRglOVaiwaXkDRKq01UZxrFRrJYPuJxF3bG5Pj_upqHUxWoVL-JGIDPLbqq5ab_UYmLYCJrWaF9tAlhao45cSQHrjO6c3Yss3rH-1sqa24nDREZr6id3EqofVkalJ-tYyTqUm6kJa2VVX4bLAB3iyS-A4VyWdQ0SIBNBBIDQeRiq2V46oWOMdmVFNo7jww',
    summary: 'Formal breakdown of asynchronous leader election, safety guarantees, split-brain mitigation, and state machine replication.',
    speakers_count: 2,
    speakers: ['Prof. Robert Morris', 'Teaching Assistant'],
    chapters: [
      { index: 0, title: 'State Machine Replication Overview', start_time: 0, end_time: 750, summary: 'Replicating determinism across unreliable networks.', speaker: 'Prof. Morris', density_score: 94 },
      { index: 1, title: 'Paxos Phase 1 & 2 Propose-Accept Rounds', start_time: 750, end_time: 1800, summary: 'Quorums, ballot numbers, and consensus proofs.', speaker: 'Prof. Morris', density_score: 99 }
    ]
  }
]
