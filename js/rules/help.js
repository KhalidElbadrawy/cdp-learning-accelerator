// The how-to manual: one section per screen. The same text feeds the full manual (How to use, in the
// sidebar) and the help tip that opens on each screen. Screens are made by tools/help-shots.py.
// Pure data: change the wording here without touching the views.

export const HELP_GROUPS = ['Start', 'Define', 'Design', 'Assess', 'Create learning paths', 'Around the tool'];

export const HELP = [
  {
    key: 'start', group: 'Start', title: 'Getting started', screens: [],
    what: 'The tool takes one platform initiative from the business need to a Design Document the vendor can build from. You move through three phases: Define, Design and Assess.',
    steps: [
      'On the landing page, choose "Dashboard". The Dashboard opens.',
      'Choose "Start a new initiative". The first step, Business Needs, opens.',
      'Work through the steps in order. Each step opens when the one before it is complete.',
      'Use the phase timeline at the top, or the step bar under it, to go back to any finished step.'
    ],
    tips: [
      'Your work is saved automatically. The chip at the top right shows "Saved".',
      'Initiatives are shared: everyone with the link sees and can edit the same ones.',
      '"Take the tour" in the sidebar gives a one-minute walk through the screen.',
      'This guide is always one click away: "How to use" on the landing page and in the sidebar, and "Help" at the top of every step.'
    ]
  },
  {
    key: 'needs', group: 'Define', title: 'Business Needs', screens: ['needs'],
    what: 'Record what the platform is, what must change and when it goes live. Every later step uses these four inputs.',
    steps: [
      'Type the platform name.',
      'Pick the go-live date. It anchors the timing of each learning path.',
      'Write each business outcome on its own line. Use "Add another outcome" for more.',
      'List the critical processes the platform changes. Use "Add another process" for more.',
      'Choose "Save and continue".'
    ],
    tips: [
      'Write outcomes you can measure, for example "Fewer content support tickets".',
      'The button stays off until all four inputs are filled.'
    ]
  },
  {
    key: 'personas', group: 'Define', title: 'Persona Selection', screens: ['personas', 'repo'],
    what: 'Choose the groups of people the platform affects. Each selected persona gets its own proficiency level, modes and learning path.',
    steps: [
      'Read each persona card. "View persona profile" opens its full definition and typical roles.',
      'Tick every persona the platform affects. "Select all" ticks them all.',
      'Choose "Confirm Persona Selection".'
    ],
    tips: [
      'Select only personas who will really use or govern the platform. Each one adds a learning path to design.',
      'You can come back and change the selection; later steps adjust to it.'
    ]
  },
  {
    key: 'proficiency', group: 'Define', title: 'Proficiency Level', screens: ['proficiency'],
    what: 'Set how capable each persona must be. For each of four capability domains you answer three Yes or No questions, and the tool works out the level: Essential, Proficient or Advanced.',
    steps: [
      'Choose a persona from the tabs at the top of the card.',
      'Answer the three questions in each domain: Platform usage, Role knowledge, End-to-end process knowledge and Supporting others.',
      'Repeat for every persona. A tick on the tab shows a persona is complete.',
      'Choose "Continue to Capability Architecture".'
    ],
    tips: [
      'The first "No" sets the level for that domain. All "Yes" means Advanced.',
      'Each persona starts from its default level. Change an answer only where your platform differs.'
    ]
  },
  {
    key: 'capability', group: 'Define', title: 'Capability Architecture', screens: ['capability'],
    what: 'Review the proficiency matrix: every persona against the four capability domains. Confirming it closes the Define phase and opens Design.',
    steps: [
      'Check each persona\'s level in every domain and its overall level.',
      'If a level looks wrong, choose "Back to proficiency level" and change the answers.',
      'Choose "Confirm Capability Architecture".'
    ],
    tips: [
      'The overall level is the persona\'s highest domain level. It decides which learning and assessment modes are suggested.'
    ]
  },
  {
    key: 'learning', group: 'Design', title: 'Learning Modes', screens: ['learning'],
    what: 'Choose how each persona will learn. The tool pre-selects the modes the framework sets for the persona\'s level.',
    steps: [
      'For each persona, review the ticked learning modes.',
      'Tick or untick modes where your initiative needs something different.',
      'Open "Show higher-level modes" to see modes above the persona\'s level.',
      'Choose "Continue to Assess".'
    ],
    tips: [
      'A choice outside the framework is marked "Not compliant with CDP Learning Framework". It is allowed, and it is recorded in the Design Document as a deviation to be decided.',
      'Every persona needs at least one learning mode.'
    ]
  },
  {
    key: 'assess', group: 'Assess', title: 'Assessment Modes', screens: ['assess'],
    what: 'Choose how each persona proves readiness. Each assessment mode comes with the evidence it produces and where that evidence comes from.',
    steps: [
      'For each persona, review the ticked assessment modes.',
      'Tick or untick modes as needed. Up to three per level is advised.',
      'Choose "Review readiness evidence".'
    ],
    tips: [
      'Each persona needs at least one assessment mode.',
      'Prefer modes whose evidence the platform already records, such as usage data.'
    ]
  },
  {
    key: 'evidence', group: 'Assess', title: 'Readiness Evidence', screens: ['evidence'],
    what: 'See, per persona, the evidence to look for and its source. These measures feed the Effectiveness Tracking Plan.',
    steps: [
      'Read the table for each persona: assessment mode, level, readiness evidence and evidence source.',
      'If something is missing, choose "Back to assessment modes" and adjust.',
      'Choose "Confirm and create learning paths". You return to Design to build the paths.'
    ],
    tips: ['Nothing is typed on this screen. It is a check before the learning paths are built.']
  },
  {
    key: 'upload', group: 'Create learning paths', title: 'Upload Activities', screens: ['upload'], extraShot: 'paste',
    what: 'Bring in every system activity the platform has. The tool turns them into the content of each learning path.',
    steps: [
      'Choose "Download the template" and share it with the platform vendor to fill in. It has four columns: System module, Process, Activity, Platform role.',
      'Choose the filled file, or drop it on the upload box. Excel (.xlsx) and CSV both work.',
      'Check the message: it shows how many activities were read and lists any skipped rows.',
      'Choose "Classify activities".'
    ],
    tips: [
      'If the file cannot be read, for example because your organisation blocks uploads, choose "Paste the data instead". Copy the rows in your spreadsheet, click a cell in the sheet and press Ctrl + V. Thousands of rows are fine.',
      'If your copy includes the header row, each column goes to the right place automatically.',
      'Uploading an updated file keeps the choices you already made for unchanged rows.'
    ]
  },
  {
    key: 'classify', group: 'Create learning paths', title: 'Content Type and Proficiency', screens: ['classify'],
    what: 'Each activity gets a content type, and the content type sets its proficiency. The tool classifies every row and shows its reason and confidence.',
    steps: [
      'Scan the table. The "Why" column explains each classification.',
      'Use the filters "Needs review" and "Low confidence" to find rows worth checking.',
      'Change the content type or proficiency of a row with its drop-down lists.',
      'When no row needs review, choose "Map personas".'
    ],
    tips: [
      'Judgement & Governance is Advanced, Practice & Observation is Proficient, Procedures is Essential.',
      'Rows you change are marked "Changed by you" and listed under that filter.'
    ]
  },
  {
    key: 'map', group: 'Create learning paths', title: 'Map Personas to Activities', screens: ['map'],
    what: 'Decide which activities each persona learns. You can map a whole platform role at once, or single activities.',
    steps: [
      'Read "Suggested mapping" and choose "Apply" or "Apply all" for the suggestions you agree with.',
      'Under "By platform role", tick a role for a persona to map all of that role\'s activities.',
      'Under "By activity", tick or untick single activities.',
      'Resolve any activity that sits above a persona\'s level: remove it, lower it or accept it.',
      'Choose "Generate learning paths".'
    ],
    tips: [
      'Accepting an activity above the persona\'s level is recorded as a deviation in the Design Document.',
      'Every persona needs at least one activity before paths can be generated.'
    ]
  },
  {
    key: 'paths', group: 'Create learning paths', title: 'Learning Paths', screens: ['paths', 'pathedit'],
    what: 'Review one learning path per persona. Each path follows the six stages of the learning journey, with its modes, activities, minutes and dates.',
    steps: [
      'Choose a persona from the tabs.',
      'Read the journey from left to right and check the total learning time.',
      'Choose "Edit path" to change minutes, or to add and remove modes on the journey.',
      'Create the lesson plan: in the "Lesson plan" card choose "Design with Rafeeq", read the draft, then choose "Save lesson plan". This is required for every persona.',
      'Optional: open Rafeeq\'s bubble and choose "Polish with Rafeeq" to get a clearer narrative and unit titles. Accept it, or choose "Revert" to go back.',
      'Tick the box under the path to mark it as reviewed. Repeat for each persona.',
      'Choose "Confirm learning paths" to continue to the Design Document hand-off.'
    ],
    tips: [
      'The lesson plan turns each learning unit into outcomes and short lessons, with the activities, learning mode and assessment for each. It goes into the Design Document for the vendor to build.',
      'The review box stays off until the persona has a saved lesson plan. "Regenerate" drafts a new one, and "Remove" deletes it.',
      'If the path changes after the plan is saved, the plan is marked out of date and must be regenerated.',
      'Polishing changes wording only. Every fact, activity and minute stays the same.',
      'Changing the mapping or the modes later regenerates the path, and it must be reviewed again.'
    ]
  },
  {
    key: 'handoff', group: 'Create learning paths', title: 'Design Document Hand-off', screens: ['handoff'],
    what: 'Produce the Design Document and send it to the vendor. It brings together the Capability Architecture, the modes and every learning path.',
    steps: [
      'Complete any open items listed on the page, such as a decision for each deviation and the owner of the measurement hand-off.',
      'Check the document in "Design Document preview".',
      'Choose "Download Design Document", or "Save as PDF" and pick "Save as PDF" as the printer.',
      'Choose "Send to vendor", check the draft email, then "Open draft in Outlook". Attach the downloaded document before sending.'
    ],
    tips: [
      'If Outlook does not open, use "Copy email text" and paste it into a new email.',
      'The document is rebuilt from your latest choices each time you download it.'
    ]
  },
  {
    key: 'dash', group: 'Around the tool', title: 'Dashboard and initiative lists', screens: ['dash', 'ongoing', 'done'],
    what: 'The Dashboard shows where every initiative stands and the next step for each. Ongoing and Completed Initiatives list them all.',
    steps: [
      'On the Dashboard, choose "Continue initiative" to return to where you stopped.',
      'Open "Ongoing Initiatives" or "Completed Initiatives" in the sidebar to see the full lists.',
      'Search by initiative name, and open any initiative from its row.',
      'To remove an initiative, choose "Delete" on its row and confirm.'
    ],
    tips: [
      'A deleted initiative can be restored from "Recently deleted initiatives" for 90 days.',
      'The bell at the top right lists initiatives that are past their due date.'
    ]
  },
  {
    key: 'rafeeq', group: 'Around the tool', title: 'Rafeeq, your AI companion', screens: [],
    what: 'Rafeeq is the robot at the bottom right. On some steps he has a suggestion, such as sharper business outcomes or a second opinion on unsure activities. The tool works fully without him.',
    steps: [
      'Look for the number on the robot: it shows he has ideas for this step.',
      'Click the robot to open his bubble, then choose the suggestion you want.',
      'Read each suggestion and accept or dismiss it.',
      'Drag the robot anywhere on the screen if he is in the way.'
    ],
    tips: [
      'Nothing changes until you accept a suggestion.',
      'After 30 seconds without activity he asks "Are you stuck?". Choose "No, thanks" to stop him asking on that step.',
      'Most of his suggestions are optional. The one exception is the lesson plan on the Learning Paths step, which is required for every persona.',
      'He appears only where an AI model is connected. Where he is not connected, the lesson plan step is skipped.'
    ]
  }
];

export const helpFor = screen => HELP.find(h => h.screens.includes(screen)) || null;
