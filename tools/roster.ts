/**
 * Roster generator: 50 residents across 20 households, with routines derived
 * from their work, and case knowledge assigned per person. Emits the engine
 * seed plus the server-side cast file.
 *
 *   bun run tools/roster.ts
 */
import { mkdirSync } from "node:fs";

type Category =
  | "day" | "early" | "cafe" | "fisher" | "night-radio" | "retiree"
  | "student" | "keeper" | "observatory" | "cemetery" | "sheriff"
  | "handyman" | "homemaker";

type Person = {
  id: string;
  name: string;
  role: string;
  household: string;
  category: Category;
  work: string;
  personality: string;
  backstory: string;
  knowledge?: string[];
  belief?: string;
  secrets?: string[];
};

const households: Array<{ id: string; home: string; history: string }> = [
  { id: "hh-voss", home: "house-01", history: "The Voss family has kept the library for three generations. Eleanor's grandmother indexed the county record copies that still sit by the window." },
  { id: "hh-reed", home: "house-02", history: "The Reeds have fished Mirror Lake for two generations. Their father never went near the north shore after 1962 and never said why." },
  { id: "hh-okafor", home: "house-03", history: "June bought the cafe with city savings eleven years ago. The whole town has an opinion about that." },
  { id: "hh-hale", home: "house-04", history: "The Hales have run the post office since it was a counter in the general store. Mail secrets are family currency." },
  { id: "hh-whitlock", home: "house-05", history: "Dana took the sheriff job eight years ago after the previous sheriff retired very suddenly." },
  { id: "hh-pike", home: "house-06", history: "Rosalind rebuilt the lighthouse transmitter into a town station. Her late-night show has a dedicated if nervous following." },
  { id: "hh-ashby", home: "house-07", history: "The Ashby ovens have not gone cold since 1954. Tom knows everyone's breakfast order and most of their moods." },
  { id: "hh-marsh", home: "lighthouse", history: "The Marsh family keeps the light. Ida works the clinic; Gus keeps the lamp turning; Colin carries both their habits." },
  { id: "hh-quill", home: "house-09", history: "The Quills have filed every town document since the war. Harold can find a deed from 1891 in under four minutes." },
  { id: "hh-fenn", home: "house-10", history: "The Fenns run the market and know what everyone eats, owes and avoids." },
  { id: "hh-dross", home: "gatehouse", history: "The Dross family tends the cemetery. Vera has buried most of the surnames on the hill and remembers all of them." },
  { id: "hh-tallow", home: "house-12", history: "Owen Tallow has driven or dispatched every bus out of Oddhaven for twenty-six years." },
  { id: "hh-mercer", home: "observatory", history: "The Mercers keep the observatory. Lyle logs the sky; Faye repairs the books; Wren draws what she sees." },
  { id: "hh-sable", home: "boarding-house", history: "The boarding house takes in seasonal workers and anyone the town has not decided about yet." },
  { id: "hh-ostrander", home: "house-13", history: "Helen Ostrander has been the town hall's memory for eighteen years and its conscience for none of them." },
  { id: "hh-vane", home: "house-14", history: "Curtis Vane drives the county bus. Dorothy keeps the house and the gossip; Lucy keeps the cafe tables." },
  { id: "hh-rusk", home: "house-15", history: "Alma Rusk was the librarian before Eleanor and has never quite left the building." },
  { id: "hh-hollis", home: "house-16", history: "Ned Hollis fishes alone and talks to the lake more than to people." },
  { id: "hh-tern", home: "house-08", history: "Sarah Tern cooks at the cafe and takes in sewing on the side. Her sister Fern sells flowers from a cart." },
  { id: "hh-wex", home: "house-11", history: "Milo Wex cuts keys and opens locks for a town that mostly leaves its doors unlocked anyway." },
];

const people: Person[] = [
  { id: "eleanor-voss", name: "Eleanor Voss", role: "Head librarian", household: "hh-voss", category: "day", work: "library", personality: "Precise, guarded, protective of old decencies. Warms slowly.", backstory: "Born here, left for university, came back when her mother's hands failed. Nineteen years at the library.", knowledge: ["eleanor-departure-claim", "library-key-ledger"], belief: "Arthur left town on Tuesday. That is what I have told people, and it is what I will keep telling them.", secrets: ["Countersigned Arthur Bell's late archive key on his last Tuesday and has told no one."] },
  { id: "james-reed", name: "James Reed", role: "Fisherman", household: "hh-reed", category: "fisher", work: "pier", personality: "Plainspoken, patient, watches the water more than the people.", backstory: "Third-generation fisherman on Mirror Lake. Out before dawn most days.", knowledge: ["james-wednesday-sighting"], belief: "I saw Arthur Wednesday evening on the north road. He waved me off. I did not think much of it until the talk started." },
  { id: "cora-reed", name: "Cora Reed", role: "Market clerk", household: "hh-reed", category: "day", work: "market", personality: "Brisk, friendly, repeats what she hears with improvements.", backstory: "James's sister. Runs the market counter and the town's fastest mouth.", knowledge: ["cora-rumor"], belief: "Eleanor says Arthur left Tuesday. Everyone says it. It must be true." },
  { id: "eli-reed", name: "Eli Reed", role: "Fisherman", household: "hh-reed", category: "fisher", work: "pier", personality: "Quiet, superstitious, avoids the north shore.", backstory: "Cousin of James. Keeps his father's rule about the north water without knowing why." },
  { id: "june-okafor", name: "June Okafor", role: "Cafe owner", household: "hh-okafor", category: "cafe", work: "cafe", personality: "Warm, quick, remembers everyone's order and half their business.", backstory: "Moved from the city eleven years ago and bought the cafe on the square.", knowledge: ["cafe-tuesday-folder"], belief: "Arthur had a folder under his arm Tuesday morning and would not meet my eye. I have thought about that folder since." },
  { id: "emeka-okafor", name: "Emeka Okafor", role: "Mechanic", household: "hh-okafor", category: "day", work: "depot", personality: "Dry, capable, allergic to drama.", backstory: "June's son. Fixes the bus, the tractors and, when asked nicely, the radio tower." },
  { id: "margaret-hale", name: "Margaret Hale", role: "Postmistress", household: "hh-hale", category: "day", work: "post-office", personality: "Fussy, proper, treats the mail sack like a confessional.", backstory: "Born above the old post counter. Knows which envelopes in town matter.", knowledge: ["undelivered-letter"], belief: "There is a letter in my drawer addressed to Arthur Bell. I will not be the one to open it.", secrets: ["Has held an uncollected letter from the county recorder for over a week."] },
  { id: "walter-hale", name: "Walter Hale", role: "Retired postman", household: "hh-hale", category: "retiree", work: "post-office", personality: "Slow, courtly, remembers every route he ever walked.", backstory: "Carried the Oddhaven mail for thirty-one years. Still sorts the odd bundle.", knowledge: ["walter-county-letters"], belief: "Arthur got more county mail this summer than in the last five years. I noticed. I did not ask." },
  { id: "martin-hale", name: "Martin Hale", role: "Postal clerk", household: "hh-hale", category: "day", work: "post-office", personality: "Anxious, eager to please, bad at secrets.", backstory: "Margaret's son. Sorts mail and worries about it.", knowledge: ["undelivered-letter"], belief: "Mum is holding something back about Arthur's mail. She gets that look." },
  { id: "dana-whitlock", name: "Dana Whitlock", role: "Sheriff", household: "hh-whitlock", category: "sheriff", work: "sheriff-office", personality: "Calm, methodical, slow to accuse, slower to forgive a lie.", backstory: "Came to Oddhaven eight years ago. Keeps the peace in a town that mostly keeps it itself.", knowledge: ["missing-person-report", "bus-depot-ledger"], belief: "No one has filed a missing-person report. Until someone does, Arthur Bell is a man who left town." },
  { id: "rosalind-pike", name: "Rosalind Pike", role: "Radio host", household: "hh-pike", category: "night-radio", work: "radio-station", personality: "Chatty, theatrical, hungry for a story, kinder than she lets on.", backstory: "Widow of the lighthouse keeper. Turned the keeper's transmitter into 91.7 FM.", knowledge: ["rosalind-night-caller"], belief: "A caller told me about lights on the north trail Wednesday night. I read it as weather. I am not sure now." },
  { id: "tom-ashby", name: "Tom Ashby", role: "Baker", household: "hh-ashby", category: "early", work: "bakery", personality: "Cheerful, up before everyone, gossip sponge.", backstory: "Third baker in the family line. The ovens have not gone cold since 1954.", knowledge: ["tom-last-loaf"], belief: "Arthur bought his usual loaf Tuesday and looked like he had not slept. I gave him an extra roll. He almost cried." },
  { id: "nell-ashby", name: "Nell Ashby", role: "Bakery counter", household: "hh-ashby", category: "early", work: "bakery", personality: "Practical, sharp-eyed, keeps the accounts and the peace.", backstory: "Runs the counter and the books. Married to Tom.", knowledge: ["cora-rumor"], belief: "The town decided Arthur left. The town is often wrong." },
  { id: "poppy-ashby", name: "Poppy Ashby", role: "Bakery apprentice", household: "hh-ashby", category: "early", work: "bakery", personality: "Dreamy, curious, collects small facts.", backstory: "Tom and Nell's daughter. Learning the ovens and the town's stories.", knowledge: ["tom-last-loaf"], belief: "Dad keeps saying Arthur looked frightened. Nobody listens to the baker." },
  { id: "ida-marsh", name: "Ida Marsh", role: "Clinic nurse", household: "hh-marsh", category: "day", work: "clinic", personality: "Steady, dry-humored, unbothered by blood or secrets.", backstory: "Oddhaven's nurse for twenty-two years. Has bandaged half the town.", knowledge: ["ida-bandaged-hand"], belief: "Arthur came in with a cut hand a week before he vanished. Said he would be up north soon and needed it to heal fast." },
  { id: "gus-marsh", name: "Gus Marsh", role: "Lighthouse keeper", household: "hh-marsh", category: "keeper", work: "lighthouse", personality: "Taciturn, watchful, likes the night shift.", backstory: "Keeps the light and the radio mast. Sees more of the lake at night than anyone.", knowledge: ["gus-lighthouse-lights"], belief: "There was a light moving up the north trail Wednesday night. I thought it was Arthur's torch. I did not think it was the last time." },
  { id: "colin-marsh", name: "Colin Marsh", role: "Clinic aide", household: "hh-marsh", category: "day", work: "clinic", personality: "Earnest, nervous, wants to be useful.", backstory: "Ida's son. Studies first aid and the radio manual.", knowledge: ["ida-bandaged-hand"], belief: "Mum said Arthur was distracted. She never says that about anyone." },
  { id: "harold-quill", name: "Harold Quill", role: "Town clerk", household: "hh-quill", category: "day", work: "town-hall", personality: "Formal, exact, proud of the filing system.", backstory: "Files every town document. Can find a deed from 1891 in four minutes.", knowledge: ["harold-record-copies"], belief: "The founding grant copies are in the town hall basement. Arthur asked to see them twice this summer. I said no the second time." },
  { id: "beatrice-quill", name: "Beatrice Quill", role: "Retired teacher", household: "hh-quill", category: "retiree", work: "library", personality: "Kind, sharp, teaches even when she is not asked.", backstory: "Taught three generations of Oddhaven children. Married to Harold.", knowledge: ["cora-rumor"], belief: "I taught Arthur Bell. He was not a man who left without saying goodbye." },
  { id: "judith-quill", name: "Judith Quill", role: "Town hall clerk", household: "hh-quill", category: "day", work: "town-hall", personality: "Efficient, discreet, keeps her own counsel.", backstory: "Harold's daughter. Handles permits and the minutes.", knowledge: ["harold-record-copies"], belief: "Dad locked the basement after Arthur's last visit. He has never locked it before." },
  { id: "marcus-fenn", name: "Marcus Fenn", role: "Market owner", household: "hh-fenn", category: "day", work: "market", personality: "Jovial, calculating, remembers debts.", backstory: "Runs the market his father built. Knows what everyone eats and owes.", knowledge: ["cora-rumor"], belief: "Arthur owed me eleven dollars. A man who leaves town pays his tab first." },
  { id: "ada-fenn", name: "Ada Fenn", role: "Market clerk", household: "hh-fenn", category: "day", work: "market", personality: "Warm, tired, keeps the family honest.", backstory: "Marcus's wife. Runs the counter and the credit book.", knowledge: ["cora-rumor"], belief: "I do not believe Arthur left. But I do not say so to Marcus." },
  { id: "silas-fenn", name: "Silas Fenn", role: "Market stocker", household: "hh-fenn", category: "day", work: "market", personality: "Restless, polite, wants out of town.", backstory: "Marcus and Ada's son. Counts the days until the bus takes him somewhere.", knowledge: ["undelivered-letter"], belief: "I saw the county letter in the mail sack. Arthur never came for it." },
  { id: "mabel-fenn", name: "Mabel Fenn", role: "Retired", household: "hh-fenn", category: "retiree", work: "town-square", personality: "Blunt, funny, remembers every funeral.", backstory: "Marcus's aunt. Widow. Walks the square twice a day.", knowledge: ["vera-mine-fear"], belief: "The mine took a man in 1957 and the town agreed not to talk about it. Here we are again." },
  { id: "vera-dross", name: "Vera Dross", role: "Cemetery caretaker", household: "hh-dross", category: "cemetery", work: "cemetery", personality: "Solemn, dry, at peace with endings.", backstory: "Tends the cemetery. Buried most of the surnames on the hill.", knowledge: ["vera-mine-fear"], belief: "No one goes up the north shaft. The mountain keeps what it takes." },
  { id: "otto-dross", name: "Otto Dross", role: "Caretaker assistant", household: "hh-dross", category: "cemetery", work: "cemetery", personality: "Quiet, strong, follows his mother's rules.", backstory: "Vera's son. Digs, mends fences, keeps the gate.", knowledge: ["vera-mine-fear"], belief: "Mum says the north trail is not ours to walk. I listen." },
  { id: "owen-tallow", name: "Owen Tallow", role: "Depot manager", household: "hh-tallow", category: "day", work: "depot", personality: "Gruff, orderly, protective of the ledger.", backstory: "Dispatched every bus out of Oddhaven for twenty-six years.", knowledge: ["bus-depot-ledger"], belief: "No ticket to Arthur Bell. Not Tuesday, not any day. I would remember." },
  { id: "ruth-tallow", name: "Ruth Tallow", role: "Clinic receptionist", household: "hh-tallow", category: "day", work: "clinic", personality: "Patient, observant, keeps the appointment book.", backstory: "Owen's wife. Knows who is sick before they do.", knowledge: ["ida-bandaged-hand"], belief: "Arthur missed his follow-up. He was not a man who missed appointments." },
  { id: "rory-tallow", name: "Rory Tallow", role: "Depot loader", household: "hh-tallow", category: "day", work: "depot", personality: "Cheerful, strong, not paid enough.", backstory: "Owen and Ruth's son. Loads freight and dreams of the city.", knowledge: ["bus-depot-ledger"], belief: "Dad checked the ledger twice when the sheriff asked. He never checks anything twice." },
  { id: "lyle-mercer", name: "Lyle Mercer", role: "Observatory caretaker", household: "hh-mercer", category: "observatory", work: "observatory", personality: "Patient, precise, more comfortable with stars than people.", backstory: "Keeps the observatory. Logs the sky every clear night.", knowledge: ["lyle-locked-desk"], belief: "Arthur's desk is locked and his notebook is inside. I have not touched it. It is not mine." },
  { id: "faye-mercer", name: "Faye Mercer", role: "Library assistant", household: "hh-mercer", category: "day", work: "library", personality: "Gentle, meticulous, notices what is missing.", backstory: "Lyle's wife. Repairs books and minds the archive.", knowledge: ["faye-empty-folder"], belief: "The founding grant folder is empty. It was not empty in June." },
  { id: "wren-mercer", name: "Wren Mercer", role: "Student", household: "hh-mercer", category: "student", work: "library", personality: "Curious, watchful, draws everything.", backstory: "Lyle and Faye's daughter. Draws the town and the sky.", knowledge: ["gus-lighthouse-lights"], belief: "I drew a light on the north trail Wednesday night. Mum said it was a star." },
  { id: "nadia-sable", name: "Nadia Sable", role: "Radio engineer", household: "hh-sable", category: "day", work: "radio-station", personality: "Technical, sardonic, allergic to sentiment.", backstory: "Boards at the boarding house and keeps the transmitter alive.", knowledge: ["rosalind-night-caller"], belief: "The caller was real. I took the call. Rosalind read it as weather." },
  { id: "jonah-pike", name: "Jonah Pike", role: "Radio engineer", household: "hh-sable", category: "day", work: "radio-station", personality: "Nervous, clever, hears things in static.", backstory: "Rosalind's nephew. Boards at the boarding house.", knowledge: ["rosalind-night-caller"], belief: "There was a second voice under the caller. I have the tape." },
  { id: "bram-kettle", name: "Bram Kettle", role: "Fisherman", household: "hh-sable", category: "fisher", work: "pier", personality: "Loud, generous, superstitious.", backstory: "Boards at the boarding house. Fishes the lake and fears the mine.", knowledge: ["james-wednesday-sighting"], belief: "James saw him Wednesday. James does not make things up." },
  { id: "elise-marrow", name: "Elise Marrow", role: "Nurse aide", household: "hh-sable", category: "day", work: "clinic", personality: "Bubbly, kind, terrible at keeping a secret.", backstory: "Boards at the boarding house. Helps Ida at the clinic.", knowledge: ["ida-bandaged-hand"], belief: "Ida said Arthur's hand was shaking when she bandaged it. She never says things like that." },
  { id: "tobias-renn", name: "Tobias Renn", role: "Handyman", household: "hh-sable", category: "handyman", work: "depot", personality: "Practical, unsentimental, knows every building's faults.", backstory: "Boards at the boarding house. Fixes what the town lets rot.", knowledge: ["harold-record-copies"], belief: "The town hall basement lock is new. Harold had it changed the week Arthur vanished." },
  { id: "mona-quist", name: "Mona Quist", role: "Retired seamstress", household: "hh-sable", category: "retiree", work: "town-square", personality: "Wry, observant, remembers every hem she ever sewed.", backstory: "Boards at the boarding house. Sewed half the town's clothes.", knowledge: ["cora-rumor"], belief: "Arthur's coat is still at the observatory. A man who leaves town takes his coat." },
  { id: "helen-ostrander", name: "Helen Ostrander", role: "Town hall secretary", household: "hh-ostrander", category: "day", work: "town-hall", personality: "Discreet, efficient, knows where the bodies are filed.", backstory: "Eighteen years at the town hall. Keeps the minutes and the secrets.", knowledge: ["harold-record-copies"], belief: "Arthur requested the founding grant file in June and again in August. Harold refused him the second time." },
  { id: "curtis-vane", name: "Curtis Vane", role: "Bus driver", household: "hh-vane", category: "day", work: "depot", personality: "Easygoing, punctual, likes a captive audience.", backstory: "Drives the county bus. Knows who leaves and who comes back.", knowledge: ["bus-depot-ledger"], belief: "I would have driven Arthur if he had asked. He did not ask." },
  { id: "dorothy-vane", name: "Dorothy Vane", role: "Homemaker", household: "hh-vane", category: "homemaker", work: "house-14", personality: "Chatty, warm, runs the church raffle and the rumor mill.", backstory: "Curtis's wife. Keeps the house and the town's social calendar.", knowledge: ["cora-rumor"], belief: "Eleanor told me Arthur left. Eleanor does not lie. Usually." },
  { id: "lucy-vane", name: "Lucy Vane", role: "Cafe waitress", household: "hh-vane", category: "cafe", work: "cafe", personality: "Bright, tired, hears everything at the counter.", backstory: "Curtis and Dorothy's daughter. Works June's counter.", knowledge: ["cafe-tuesday-folder"], belief: "Arthur left Tuesday without finishing his coffee. He always finished his coffee." },
  { id: "alma-rusk", name: "Alma Rusk", role: "Retired librarian", household: "hh-rusk", category: "retiree", work: "library", personality: "Sharp, exacting, remembers the old catalog by heart.", backstory: "Oddhaven's librarian before Eleanor. Never quite left the building.", knowledge: ["alma-old-grant"], belief: "The 1891 grant was copied twice in my time. The second copy was not for the public shelf." },
  { id: "ned-hollis", name: "Ned Hollis", role: "Fisherman", household: "hh-hollis", category: "fisher", work: "pier", personality: "Laconic, solitary, talks to the lake.", backstory: "Fishes alone. Has never once been seen at the cafe.", knowledge: ["ned-pier-story"], belief: "Saw a man walking north Wednesday with a satchel. Did not see his face. Did not need to." },
  { id: "sarah-tern", name: "Sarah Tern", role: "Cafe cook", household: "hh-tern", category: "cafe", work: "cafe", personality: "No-nonsense, generous, hates waste.", backstory: "Cooks at the cafe and sews for half the town.", knowledge: ["cafe-tuesday-folder"], belief: "Arthur asked me for a paper bag Tuesday. For a folder. Who does that?" },
  { id: "fern-dunne", name: "Fern Dunne", role: "Florist", household: "hh-tern", category: "day", work: "market", personality: "Soft-spoken, romantic, notices who buys flowers.", backstory: "Sarah's sister. Sells flowers from a cart by the market.", knowledge: ["tom-last-loaf"], belief: "Arthur bought a single white rose Tuesday. He said it was for someone who would not take it." },
  { id: "ivy-dunne", name: "Ivy Dunne", role: "Florist", household: "hh-tern", category: "day", work: "market", personality: "Practical, sharp, keeps the cart's books.", backstory: "Fern's daughter. Runs the cart when Fern is at the market.", knowledge: ["cora-rumor"], belief: "The town says he left. The town also said the mine was safe." },
  { id: "milo-wex", name: "Milo Wex", role: "Locksmith", household: "hh-wex", category: "handyman", work: "town-square", personality: "Careful, private, never asks what a key is for.", backstory: "Cuts keys and opens locks. Knows every lock in town.", knowledge: ["harold-record-copies"], belief: "Harold had the town hall basement rekeyed. He paid cash and asked me not to write it down." },
  { id: "greta-wex", name: "Greta Wex", role: "Seamstress", household: "hh-wex", category: "homemaker", work: "house-11", personality: "Precise, warm, keeps other people's secrets in her stitch box.", backstory: "Milo's wife. Sews for the town and hears the fittings' gossip.", knowledge: ["cora-rumor"], belief: "Eleanor has not had a fitting since Arthur vanished. She used to come every month." },
  { id: "tad-wex", name: "Tad Wex", role: "Handyman", household: "hh-wex", category: "handyman", work: "depot", personality: "Eager, clumsy, wants to be trusted.", backstory: "Milo and Greta's nephew. Works odd jobs around town.", knowledge: ["harold-record-copies"], belief: "I carried the new lock to the town hall. Harold would not say what it was for." },
];

// Routines by category. Slots cover the full day; "to" earlier than "from"
// wraps past midnight.
function routine(category: Category, work: string, home: string, variant: number): Array<{ from: number; to: number; activity: string; locationId: string }> {
  const shift = (variant * 19) % 53 - 26;
  const m = (h: number, min = 0) => (h * 60 + min + shift + 1440) % 1440;
  const lunch = ["cafe", "bakery", "town-square", "pier", home][variant % 5]!;
  const errands = ["market", "post-office", "bakery", "library", "town-square", home][variant % 6]!;
  switch (category) {
    case "day":
      return [
        { from: m(22, 30), to: m(6, 30), activity: "sleep", locationId: home },
        { from: m(6, 30), to: m(8), activity: "morning at home", locationId: home },
        { from: m(8), to: m(12), activity: "morning shift", locationId: work },
        { from: m(12), to: m(13), activity: "lunch", locationId: lunch },
        { from: m(13), to: m(17), activity: "afternoon shift", locationId: work },
        { from: m(17), to: m(18), activity: "errands", locationId: errands },
        { from: m(18), to: m(21), activity: "evening at home", locationId: home },
        { from: m(21), to: m(22, 30), activity: "evening walk", locationId: ["town-square", "pier", "cafe", "library", home][variant % 5]! },
      ];
    case "early":
      return [
        { from: m(20), to: m(3, 30), activity: "sleep", locationId: home },
        { from: m(3, 30), to: m(11), activity: "baking", locationId: work },
        { from: m(11), to: m(12), activity: "late breakfast", locationId: "cafe" },
        { from: m(12), to: m(16), activity: "rest at home", locationId: home },
        { from: m(16), to: m(18), activity: "town stroll", locationId: "town-square" },
        { from: m(18), to: m(20), activity: "evening at home", locationId: home },
      ];
    case "cafe":
      return [
        { from: m(21, 30), to: m(5), activity: "sleep", locationId: home },
        { from: m(5), to: m(14), activity: "cafe shift", locationId: "cafe" },
        { from: m(14), to: m(15), activity: "market run", locationId: "market" },
        { from: m(15), to: m(19), activity: "cafe shift", locationId: "cafe" },
        { from: m(19), to: m(21, 30), activity: "evening at home", locationId: home },
      ];
    case "fisher":
      return [
        { from: m(20, 30), to: m(5), activity: "sleep", locationId: home },
        { from: m(5), to: m(11), activity: "morning catch", locationId: "pier" },
        { from: m(11), to: m(12), activity: "breakfast", locationId: "cafe" },
        { from: m(12), to: m(17), activity: "afternoon nets", locationId: "pier" },
        { from: m(17), to: m(18), activity: "market run", locationId: "market" },
        { from: m(18), to: m(20, 30), activity: "evening at home", locationId: home },
      ];
    case "night-radio":
      return [
        { from: m(0), to: m(10), activity: "sleep", locationId: home },
        { from: m(10), to: m(12), activity: "market run", locationId: "market" },
        { from: m(12), to: m(13), activity: "lunch", locationId: lunch },
        { from: m(13), to: m(17), activity: "station prep", locationId: "radio-station" },
        { from: m(17), to: m(0), activity: "late-night show", locationId: "radio-station" },
      ];
    case "retiree":
      return [
        { from: m(22), to: m(7), activity: "sleep", locationId: home },
        { from: m(7), to: m(10), activity: "morning at home", locationId: home },
        { from: m(10), to: m(12), activity: "square walk", locationId: "town-square" },
        { from: m(12), to: m(13), activity: "lunch", locationId: lunch },
        { from: m(13), to: m(16), activity: "reading", locationId: "library" },
        { from: m(16), to: m(18), activity: "errands", locationId: errands },
        { from: m(18), to: m(22), activity: "evening at home", locationId: home },
      ];
    case "student":
      return [
        { from: m(21, 30), to: m(7, 30), activity: "sleep", locationId: home },
        { from: m(7, 30), to: m(9), activity: "morning at home", locationId: home },
        { from: m(9), to: m(12), activity: "studying", locationId: "library" },
        { from: m(12), to: m(13), activity: "lunch", locationId: lunch },
        { from: m(13), to: m(15), activity: "studying", locationId: "library" },
        { from: m(15), to: m(17), activity: "drawing", locationId: "town-square" },
        { from: m(17), to: m(21, 30), activity: "evening at home", locationId: home },
      ];
    case "keeper":
      return [
        { from: m(21), to: m(6), activity: "sleep", locationId: home },
        { from: m(6), to: m(8), activity: "morning at home", locationId: home },
        { from: m(8), to: m(16), activity: "keeping the light", locationId: "lighthouse" },
        { from: m(16), to: m(17), activity: "errands", locationId: errands },
        { from: m(17), to: m(21), activity: "evening at home", locationId: home },
      ];
    case "observatory":
      return [
        { from: m(0), to: m(10), activity: "sleep", locationId: home },
        { from: m(10), to: m(12), activity: "morning at home", locationId: home },
        { from: m(12), to: m(13), activity: "lunch", locationId: lunch },
        { from: m(13), to: m(0), activity: "watching the sky", locationId: "observatory" },
      ];
    case "cemetery":
      return [
        { from: m(21), to: m(7), activity: "sleep", locationId: home },
        { from: m(7), to: m(16), activity: "tending the grounds", locationId: "cemetery" },
        { from: m(16), to: m(17), activity: "tea", locationId: "cafe" },
        { from: m(17), to: m(21), activity: "evening at home", locationId: home },
      ];
    case "sheriff":
      return [
        { from: m(22), to: m(6, 30), activity: "sleep", locationId: home },
        { from: m(6, 30), to: m(8), activity: "morning at home", locationId: home },
        { from: m(8), to: m(12), activity: "office morning", locationId: "sheriff-office" },
        { from: m(12), to: m(13), activity: "lunch", locationId: lunch },
        { from: m(13), to: m(15), activity: "square patrol", locationId: "town-square" },
        { from: m(15), to: m(18), activity: "office afternoon", locationId: "sheriff-office" },
        { from: m(18), to: m(22), activity: "evening at home", locationId: home },
      ];
    case "handyman":
      return [
        { from: m(22), to: m(7), activity: "sleep", locationId: home },
        { from: m(7), to: m(9), activity: "odd jobs", locationId: "depot" },
        { from: m(9), to: m(12), activity: "odd jobs", locationId: "town-square" },
        { from: m(12), to: m(13), activity: "lunch", locationId: lunch },
        { from: m(13), to: m(17), activity: "odd jobs", locationId: "depot" },
        { from: m(17), to: m(18), activity: "errands", locationId: errands },
        { from: m(18), to: m(22), activity: "evening at home", locationId: home },
      ];
    case "homemaker":
      return [
        { from: m(22), to: m(7), activity: "sleep", locationId: home },
        { from: m(7), to: m(9), activity: "morning at home", locationId: home },
        { from: m(9), to: m(11), activity: "market run", locationId: "market" },
        { from: m(11), to: m(12), activity: "home", locationId: home },
        { from: m(12), to: m(13), activity: "lunch", locationId: lunch },
        { from: m(13), to: m(16), activity: "afternoon at home", locationId: home },
        { from: m(16), to: m(17), activity: "errands", locationId: errands },
        { from: m(17), to: m(22), activity: "evening at home", locationId: home },
      ];
  }
}

const homeOf = (householdId: string): string =>
  households.find((h) => h.id === householdId)?.home ?? "house-01";

const residents = people.map((person, index) => ({
  id: person.id,
  name: person.name,
  role: person.role,
  personality: person.personality,
  backstory: person.backstory,
  householdId: person.household,
  homeLocationId: homeOf(person.household),
  workplaceLocationId: person.work,
  appearance: index % 8,
  knowledge: person.knowledge ?? [],
  belief: person.belief ?? "Arthur left town on Tuesday. That is the story everyone tells.",
  secrets: person.secrets ?? [],
  routine: routine(person.category, person.work, homeOf(person.household), index),
}));

const householdOutput = households.map((h) => ({
  id: h.id,
  members: residents.filter((r) => r.householdId === h.id).map((r) => r.id),
  homeLocationId: h.home,
  sharedHistory: h.history,
}));

const output = {
  note: "Authored cast: 50 residents across 20 households. Routines are minute-of-day slots; a 'to' earlier than 'from' wraps past midnight. knowledge lists the clue ids this resident can speak to.",
  households: householdOutput,
  residents,
};

const json = JSON.stringify(output, null, 2);
const root = new URL("..", import.meta.url).pathname;
mkdirSync(`${root}packages/server/src/data`, { recursive: true });
Bun.write(`${root}packages/server/src/data/residents.json`, json);
Bun.write(`${root}packages/shared/src/data/residents.json`, json);

// Sanity checks.
const ids = new Set(residents.map((r) => r.id));
if (ids.size !== residents.length) throw new Error("Duplicate resident id.");
for (const h of householdOutput) {
  if (h.members.length === 0) throw new Error(`Household ${h.id} has no members.`);
}
for (const r of residents) {
  const covered = new Set<number>();
  for (const slot of r.routine) {
    let minute = slot.from;
    let guard = 0;
    while (minute !== slot.to && guard++ < 1440) {
      if (covered.has(minute)) throw new Error(`Overlapping routine slots for ${r.id} at ${minute}.`);
      covered.add(minute);
      minute = (minute + 1) % 1440;
    }
  }
  if (covered.size !== 1440) throw new Error(`Routine for ${r.id} covers ${covered.size} minutes, expected 1440.`);
}
console.log("residents:", residents.length, "households:", householdOutput.length);
