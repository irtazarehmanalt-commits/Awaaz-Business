"""Builds docs/Awaaz_Business_Report.docx from the project itself (code, results, screenshots).
Run:  python docs/build_report.py      (needs python-docx and Node on PATH)
"""
import json
import re
import subprocess
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
GREEN = RGBColor(0x06, 0x5F, 0x46)

doc = Document()
sec = doc.sections[0]
sec.page_height, sec.page_width = Cm(29.7), Cm(21)
sec.left_margin = sec.right_margin = Cm(2.2)
sec.top_margin = sec.bottom_margin = Cm(2.2)
normal = doc.styles["Normal"]
normal.font.name, normal.font.size = "Calibri", Pt(11.5)
normal.paragraph_format.space_after = Pt(8)
normal.paragraph_format.line_spacing = 1.2
for name, size in (("Heading 1", 18), ("Heading 2", 14), ("Heading 3", 12)):
    st = doc.styles[name]
    st.font.name, st.font.size, st.font.color.rgb = "Calibri", Pt(size), GREEN
    st.element.rPr.rFonts.set(qn("w:asciiTheme"), "Calibri") if False else None
    st.paragraph_format.space_before, st.paragraph_format.space_after = Pt(14), Pt(8)
    st.paragraph_format.keep_with_next = True


def field(paragraph, instruction, placeholder="1"):
    run = paragraph.add_run()
    for kind, text in (("begin", None), (None, instruction), ("separate", None), ("text", placeholder), ("end", None)):
        if kind in ("begin", "separate", "end"):
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), kind)
        elif kind == "text":
            el = OxmlElement("w:t")
            el.text = text
        else:
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = text
        run._r.append(el)


footer = sec.footer.paragraphs[0]
footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
footer.add_run("CSC337 Semester Project  ·  Page ")
field(footer, "PAGE")
sec.different_first_page_header_footer = True

counters = {"Figure": 0, "Table": 0}
numbers = [0, 0]


def h1(text, new_page=True):
    numbers[0] += 1
    numbers[1] = 0
    p = doc.add_heading(f"{numbers[0]}. {text}", 1)
    p.paragraph_format.page_break_before = new_page


def h2(text):
    numbers[1] += 1
    doc.add_heading(f"{numbers[0]}.{numbers[1]} {text}", 2)


def para(text, **kw):
    p = doc.add_paragraph()
    for i, part in enumerate(re.split(r"\*\*", text)):
        p.add_run(part).bold = i % 2 == 1
    p.alignment = kw.get("align", WD_ALIGN_PARAGRAPH.JUSTIFY)
    return p


def bullets(items, style="List Bullet"):
    for item in items:
        p = doc.add_paragraph(style=style)
        for i, part in enumerate(re.split(r"\*\*", item)):
            p.add_run(part).bold = i % 2 == 1


def caption(kind, text):
    counters[kind] += 1
    p = doc.add_paragraph(style="Caption")
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run(f"{kind} ")
    field(p, f"SEQ {kind} \\* ARABIC", str(counters[kind]))
    p.add_run(f": {text}")
    return p


def shade(cell, colour):
    el = OxmlElement("w:shd")
    el.set(qn("w:val"), "clear")
    el.set(qn("w:fill"), colour)
    cell._tc.get_or_add_tcPr().append(el)


def table(title, header, rows, widths=None, size=9.5):
    caption("Table", title).paragraph_format.keep_with_next = True
    t = doc.add_table(rows=1, cols=len(header))
    t.style, t.alignment = "Table Grid", WD_TABLE_ALIGNMENT.CENTER
    for r, values in enumerate([header] + rows):
        cells = t.rows[0].cells if r == 0 else t.add_row().cells
        for c, value in enumerate(values):
            cells[c].text = ""
            run = cells[c].paragraphs[0].add_run(str(value))
            run.font.size, run.bold = Pt(size), r == 0
            cells[c].paragraphs[0].paragraph_format.space_after = Pt(0)
            if r == 0:
                shade(cells[c], "D3F4E6")
            if widths:
                cells[c].width = Cm(widths[c])
    head = OxmlElement("w:tblHeader")
    t.rows[0]._tr.get_or_add_trPr().append(head)
    doc.add_paragraph().paragraph_format.space_after = Pt(0)


def figure(path, title, width=16):
    path = DOCS / path
    if not path.exists():
        raise FileNotFoundError(path)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.keep_with_next = True
    p.add_run().add_picture(str(path), width=Cm(width))
    caption("Figure", title)


def pair(a, b, title_a, title_b, width=7.2):
    """Two phone screenshots side by side, each captioned."""
    t = doc.add_table(rows=2, cols=2)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for c, (name, title) in enumerate(((a, title_a), (b, title_b))):
        cell = t.rows[0].cells[c]
        cell.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
        cell.paragraphs[0].add_run().add_picture(str(DOCS / "screenshots" / f"{name}.png"), width=Cm(width))
        counters["Figure"] += 1
        p = t.rows[1].cells[c].paragraphs[0]
        p.style, p.alignment = doc.styles["Caption"], WD_ALIGN_PARAGRAPH.CENTER
        p.add_run("Figure ")
        field(p, "SEQ Figure \\* ARABIC", str(counters["Figure"]))
        p.add_run(f": {title}")


def code(file, start, lines, title):
    source = (ROOT / file).read_text(encoding="utf-8").splitlines()
    at = next(i for i, line in enumerate(source) if start in line)
    t = doc.add_table(rows=1, cols=1)
    t.style = "Table Grid"
    cell = t.rows[0].cells[0]
    shade(cell, "F4F6F5")
    p = cell.paragraphs[0]
    p.paragraph_format.line_spacing = 1.0
    end = next((i for i in range(at + 1, at + lines) if source[i] == "}"), at + lines - 1)  # stop at the end of the function
    run = p.add_run("\n".join(source[at:end + 1]))
    run.font.name, run.font.size = "Consolas", Pt(8.5)
    caption("Figure", f"{title} ({file})")


def md_table(text):
    rows = [[c.strip() for c in line.strip().strip("|").split("|")] for line in text.splitlines() if line.startswith("|")]
    return [r for r in rows if not all(set(c) <= set("-") for c in r)]


def md_tables(path):
    """Splits a results file into its tables."""
    tables, current = [], []
    for row in md_table((DOCS / path).read_text(encoding="utf-8")):
        if row[0] in ("Query", "Cache result", "Endpoint") and current:
            tables.append(current)
            current = []
        current.append(row)
    tables.append(current)
    return tables


def zap(name):
    data = json.loads((DOCS / "results" / "zap" / f"{name}.json").read_text(encoding="utf-8"))
    return {a["name"]: (a["riskdesc"].split(" ")[0], a["count"]) for site in data["site"] for a in site["alerts"]}


catalogue = json.loads(subprocess.run(
    ["node", "--input-type=module", "-e",
     "import {ACTIONS} from './src/catalogue/actions.js';"
     "console.log(JSON.stringify(Object.entries(ACTIONS).map(([k,a])=>({name:k,kind:a.kind,customer:a.customer||'-',description:a.description,schema:a.schema}))))"],
    cwd=ROOT / "server", capture_output=True, text=True, check=True, encoding="utf-8").stdout)


def results(prefix):
    return [json.loads(f.read_text(encoding="utf-8")) for f in sorted((ROOT / "eval" / "results").glob(f"{prefix}-*.json"))]


# ---------------------------------------------------------------- title page
V2 = "screenshots/v2/"


def shot(name, title, width=16):
    figure(V2 + name, title, width)


from docx.enum.section import WD_ORIENT


def orient(landscape):
    s = doc.add_section(WD_SECTION.NEW_PAGE)
    s.different_first_page_header_footer = False
    s.orientation = WD_ORIENT.LANDSCAPE if landscape else WD_ORIENT.PORTRAIT
    s.page_width, s.page_height = (Cm(29.7), Cm(21)) if landscape else (Cm(21), Cm(29.7))
    m = Cm(1.5) if landscape else Cm(2.2)
    s.left_margin = s.right_margin = s.top_margin = s.bottom_margin = m


def wide_figure(path, title, width):
    """A diagram on its own landscape page, so small labels stay readable."""
    orient(True)
    figure(path, title, width)
    orient(False)


def centred(text, size, bold=False, colour=None, before=0):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(before)
    r = p.add_run(text)
    r.font.size, r.bold = Pt(size), bold
    if colour:
        r.font.color.rgb = colour


centred("COMSATS UNIVERSITY ISLAMABAD", 20, True, before=40)
centred("Department of Computer Science", 14)
centred("Advanced Web Technologies (CSC337)  ·  Semester Project", 13)
centred("Awaaz Business", 40, True, GREEN, 80)
centred("A voice-first, multi-tenant business assistant and chat platform\nfor Pakistani small businesses", 14)
centred("Complete System Report", 16, True, before=20)
centred("Student name: ______________________", 13, before=110)
centred("Registration number: ______________________", 13)
centred("Instructor: ______________________", 13)
centred("Submission date: ______________________", 13)

doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
doc.add_paragraph().add_run("Table of Contents").font.size = Pt(18)
field(doc.add_paragraph(), 'TOC \\o "1-2" \\h \\z \\u', "Update this field to build the table of contents (F9).")

# ---------------------------------------------------------------- 1
h1("Introduction and Requirements")
h2("Problem statement")
para("Many small business owners in Pakistan, such as shopkeepers, tailors, wholesalers and workshop owners, are not comfortable with typed, English-language software. Their records of who bought what, who still owes money and how much stock is left are often kept on paper or in memory. Software that requires typing in English excludes exactly the people who would benefit from it.")
para("**Awaaz Business** is a web application, similar in spirit to WhatsApp Business, in which the owner runs the business by speaking in their own language. The system converts speech to text, translates it to English, works out what the owner wants, shows it back using icons and numbers, and acts only after the owner presses Confirm. Every contact has a chat, bills are sent as PDF files, and when the contact is itself a business using the system, the two shops chat and exchange bills live.")
h2("Users and roles")
table("User roles", ["Role", "How they use the system", "What they can do"], [
    ["Business owner", "Logs in with a phone number; speaks commands; taps large buttons", "Every catalogue action, confirm or cancel, chats, PDF bills, ledgers, stock, dashboard, profile"],
    ["Contact (customer role)", "Logs in with the same phone-number flow; one number is one account", "Sees the chats, bills, payments and reminders of every business that saved the number; accepts or rejects bills; replies; receives everything live"],
    ["Platform admin", "Separate address (/?as=admin); only numbers listed in ADMIN_PHONES", "Sees all businesses, their contacts and numbers, and who has talked to whom; never message text"]], [3.4, 5.4, 7.4])
para("The customer role of the project description is implemented as a **contact account**. Every phone number opens the same application; when a business has saved that number, its chats and bills appear for the person under the Businesses tab. If the person also runs a business, it is the same account, so two shops that save each other's numbers share one conversation.")
h2("Functional requirements")
table("Functional requirements", ["ID", "Requirement"], [
    ["FR1", "Phone-number-only login with a simulated six-digit one-time code; a new number creates a new business"],
    ["FR2", "Business profile on first login (name typed or spoken, owner, city, type, colour, language)"],
    ["FR3", "Record speech in the browser and process it in Urdu, Punjabi, Pashto, Sindhi or Saraiki"],
    ["FR4", "Turn speech into one or more structured actions validated by a strict JSON schema"],
    ["FR5", "Require confirmation before any action; expire pending actions after five minutes"],
    ["FR6", "Ask for missing details; let the owner pick or correct the customer from the full contact list"],
    ["FR7", "Manage contacts, invoices, payments, discounts, cancellations, stock, prices, expenses, reminders and messages"],
    ["FR8", "Answer questions about sales, dues, best customers, stock, expenses, profit and a customer's history"],
    ["FR9", "A WhatsApp-style chat per contact, with voice commands inside the chat applying to that contact"],
    ["FR10", "Bills as PDF files, shared to WhatsApp, e-mail or downloaded"],
    ["FR11", "Live two-way chat and bill exchange between two businesses; the receiver accepts or rejects a bill"],
    ["FR12", "Dashboards: today's sales, month, dues, profit, seven-day chart for every business; platform admin overview"],
    ["FR13", "Stock kept in the owner's own words (Urdu names), with English translations stored as aliases"]], [1.6, 14.6])
h2("Non-functional requirements")
table("Non-functional requirements", ["Quality", "Target and approach"], [
    ["Usability", "Daily work by voice; icons, large targets, right-to-left layout; phone layout and a desktop layout like WhatsApp Web"],
    ["Security", "Hashed OTP, short-lived JWTs, tenant isolation that fails closed, hardened headers, admin by allow-list"],
    ["Privacy", "Raw audio deleted after processing; phone numbers masked in logs; admin sees counts, never message text"],
    ["Reliability", "Idempotent consumers, retry and dead-letter topic; only voice features fail if Kafka is down"],
    ["Performance", "Summary served from Redis; indexed queries; no N+1 in the invoice list"],
    ["Cost", "Only free and open-weight AI models running locally"],
    ["Testability", "Mock mode and text injection: the whole system runs without a GPU or internet"],
    ["Operability", "One-command start; the console prints which parts are running; /api/health and /metrics"]], [3, 13.2])
h2("Scope decisions")
bullets([
    "Balochi is the optional sixth language and is not included; the other five are supported end to end.",
    "The business name can be typed or spoken (microphone beside the field). Daily business commands are spoken; chat messages and the contact form can be typed, because owners asked for a WhatsApp-like experience.",
    "Customers and other businesses use one kind of account. This replaced a separate customer login so that one phone number never has two identities.",
    "Delivery of OTP codes, reminders and messages is simulated inside the application, as the description requires. WhatsApp and e-mail sharing of PDF bills uses the device's own apps; the owner presses Send."])

h2("Requirements traceability")
para("The table below maps every item of the project description to where it is implemented and to its evidence in this report. The status is stated honestly: one item, the per-language evaluation on recorded human speech, is still open.")
table("Traceability of the project description", ["Item", "Requirement (short)", "Status", "Where / evidence"], [
    ["T1.1", "Large mic button, upload with size and duration limits", "Met", "§4.3–4.4, MediaRecorder, 2 MB / 30 s, magic-byte check"],
    ["T1.2", "Four stages: STT, translate, understand, validate", "Met", "§2.3 and §3.1, request-flow figure"],
    ["T1.3", "Free / open-source models with licences", "Met", "§3.2, Table 'Models and services'"],
    ["T1.4", "Mock mode / text injection", "Met", "AI_MODE=mock, samples, text box; all screenshots use it"],
    ["T1.5", "Own action catalogue with JSON schemas", "Met", "§3.4–3.5, 19 actions, Ajv schemas"],
    ["T1.6", "Open-ended speech (several actions, corrections, questions)", "Met", "§3.6, unit tests 'rule interpreter'"],
    ["T1.7", "Never execute model output directly", "Met", "§3.7 grounding guard, schema, confirmation"],
    ["T1.8", "Unclear audio, missing details, unsupported", "Met", "§4.5, Figures of missing / choice / unsupported cards"],
    ["T1.9", "≥ 10 recorded commands per language, per-language table", "Open", "§3.12: text and synthetic-speech results only; human recordings still needed"],
    ["T2.1", "Every action end to end in MongoDB", "Met", "API tests 'every catalogue action'"],
    ["T2.2", "Mandatory confirmation, transcript, icons, expiry", "Met", "§4.4, five-minute expiry bar"],
    ["T2.3", "Invoices: unique number, lines, total, date, status", "Met", "§4.9, payment updates status"],
    ["T2.4", "Ambiguous names: choose or add", "Met", "§4.5, contact picker (Figure 'contact picker')"],
    ["T2.5", "Customer role, live notifications", "Met (as contact account)", "§4.3, §4.8, Businesses tab, accept / reject, reminders"],
    ["T2.6", "Simple owner interface, works on a phone", "Met", "§4.11 phone screenshots; dashboard with mic, history, summary"],
    ["T3.1", "OTP: 6 digits, expiry, hashed, attempts, rate limit, interface", "Met", "§4.1, §5.3"],
    ["T3.2", "JWT access + refresh, roles", "Met", "§5.3, roles owner, customer, admin"],
    ["T3.3", "Shared DB with tenant key, fail closed, Kafka and rooms", "Met", "§5.1, tenant plugin, isolation script"],
    ["T3.4", "Headers, CORS, rate limits, validation, secrets, masked logs", "Met", "§5.4"],
    ["T3.5", "OWASP ZAP before and after", "Met", "§5.7, scan re-run on 22 Dec 2026"],
    ["T3.6", "Audio retention policy", "Met", "§5.6"],
    ["T4.1", "Kafka flow: received → interpreted → confirmed → domain events", "Met", "§2.5, Figure 'Kafka topics'"],
    ["T4.2", "≥ 4 topics, tenant key, ≥ 3 groups, idempotency, DLQ", "Met", "18 topics, 5 groups, awaaz.dlq"],
    ["T4.3", "Kafka down: only voice fails", "Met", "API test 'keeps everything except voice working'"],
    ["T4.4", "Redis summary cache, tenant keys, invalidation, fallback, timings", "Met", "§2.6, §6.2"],
    ["T4.5", "Indexes with EXPLAIN, no N+1", "Met", "§6.1"],
    ["T4.6", "Socket.IO tenant rooms, live status", "Met", "§2.7, Figure 'chat flow'"],
    ["T5.1", "Unit, API (Supertest), isolation script ≥ 5 checks", "Met", "§6.4: 31 unit, 32 API, 10 isolation checks"],
    ["T5.2", "Playwright end-to-end", "Met", "§6.4: 9 end-to-end tests"],
    ["T5.3", "Structured logs with request id, no personal data", "Met", "§4.14"],
    ["T6", "Formal report with diagrams and screenshots", "Met", "This document"]], [1.3, 5.9, 2.2, 6.8], 8.5)

# ---------------------------------------------------------------- 2
h1("System Architecture")
h2("Overview")
para("The system has four parts: a React web application, one Node.js process that holds the API, the Socket.IO server and all Kafka consumers, a Python service holding the speech and translation models, and three data services (MongoDB, Redis and Apache Kafka). The language model for understanding runs in Ollama. Long-running AI work never happens inside an HTTP request: the API stores the audio, publishes an event and answers at once; consumers do the rest and the browser is told over Socket.IO.")
h2("Detailed system architecture and protocols")
para("The figure on the next page shows every component, the port it listens on, and the protocol on every connection. The numbered circles refer to the legend at the bottom of the figure and to the protocol table that follows it. The Node.js box is a single operating-system process: the Kafka consumer groups run inside it, beside the HTTP and Socket.IO servers, and the realtime consumer hands events to Socket.IO by a direct function call.")
wide_figure("diagrams/architecture.png", "Detailed system architecture with protocols and ports", 22.3)
table("Network protocols used by the system", ["#", "From → to", "Protocol / port", "Payload and security"], [
    ["1", "Browser → API", "HTTPS (HTTP/1.1), port 4000 behind TLS in production", "REST + JSON; multipart/form-data for audio; JWT Bearer; httpOnly refresh cookie"],
    ["2", "Browser ↔ Socket.IO", "WebSocket (WSS) via Engine.IO; long-polling fallback", "JWT verified at the handshake; the server chooses the rooms"],
    ["3", "Contact / other shop", "Same as 1 and 2", "Same account type as the owner"],
    ["4", "Admin → API", "HTTPS REST", "Allow-listed numbers only; counts and numbers, no message text"],
    ["5", "Monitoring → API", "HTTP GET /metrics", "Prometheus text format; internal network only"],
    ["6", "API → Kafka", "Kafka binary protocol over TCP 9092", "Produce; key = tenantId; JSON envelope with eventId and requestId"],
    ["7", "Kafka → consumers", "Kafka Fetch / OffsetCommit over TCP 9092", "5 consumer groups; 3 tries then awaaz.dlq"],
    ["8", "API → Redis", "RESP over TCP 6379", "GET, SET EX 60, DEL; key t:<tenantId>:summary"],
    ["9", "API → MongoDB", "MongoDB wire protocol (OP_MSG, BSON) over TCP 27017", "Every tenant document carries tenantId"],
    ["10", "Pipeline → AI service", "HTTP/1.1, port 8000", "POST /transcribe (multipart), POST /translate (JSON), GET /health; 120 s timeout"],
    ["11", "Pipeline → Ollama", "HTTP/1.1, port 11434", "POST /api/chat with a JSON-schema format, temperature 0, keep-alive 30 min"],
    ["12", "Pipeline → Groq (optional)", "HTTPS (TLS) port 443", "Only when AI_MODE=groq; off by default"],
    ["13", "Realtime consumer → Socket.IO", "In-process function call", "Emit to owner:<tenant>, customer:<t>:<c>, phone:<number>"],
    ["14", "Models → GPU", "CUDA", "Whisper and Qwen3 share a 4 GB RTX 3050; NLLB on the CPU"]], [0.8, 3.6, 5.2, 6.6], 8.5)

h2("How a voice request reaches the AI")
para("The figure on the next page follows one spoken command message by message. The browser uploads the recording and receives 202 Accepted at once; it never waits for the models. The pipeline consumer calls the speech service twice (transcription, then translation) and Ollama once, then runs four deterministic safety steps before anything is stored as a proposal for the owner.")
wide_figure("diagrams/aiflow.png", "Request lifecycle from microphone to the AI models and back", 26.5)
bullets([
    "**Upload.** POST /api/commands carries the audio (Opus in WebM, at most 2 MB and 30 seconds) and the chosen language. The server checks the real file signature, applies a per-tenant rate limit, saves the file under a random name and inserts a Command with status processing.",
    "**Event.** voice.command.received is produced with the tenant id as the message key, so the commands of one business stay in order.",
    "**Speech to text.** The pipeline sends the file to the FastAPI service (POST /transcribe). faster-whisper runs Whisper large-v3-turbo on the GPU with beam search 5 and voice-activity filtering; low confidence or no speech returns the status unclear.",
    "**Translation.** POST /translate runs NLLB-200 with the source code urd_Arab, pbt_Arab or snd_Arab and the target eng_Latn.",
    "**Understanding.** POST /api/chat to Ollama sends the catalogue descriptions and the English text, with a JSON schema as the required output format and temperature 0. If Ollama is unavailable, a deterministic rule interpreter is used instead.",
    "**Safety steps.** The grounding guard removes any number or name the owner never said; Ajv validates each action against its strict schema; customer names are matched to saved contacts; inside a chat the chat's contact is used; for stock spoken in Urdu the owner's own word is kept as the item name.",
    "**Result.** The Command is updated (actions, status, expiry five minutes later), the audio file is deleted, command.interpreted is produced, and the realtime consumer pushes it to the owner's room over WSS."])

h2("Component diagram")
figure("diagrams/component.png", "Component diagram", 14.5)
h2("Kafka event flow")
para("Every message is keyed by the tenant id, so the events of one business stay ordered within a partition. Five consumer groups process them independently. The executor publishes domain events after it has changed the data; the audit group stores every event, and the realtime group turns events into Socket.IO messages.")
figure("diagrams/events.png", "Kafka topics and consumer groups", 13)
table("Kafka topics", ["Topic", "Produced by", "Consumed by"], [
    ["voice.command.received", "API (upload)", "pipeline, audit"],
    ["command.status, command.interpreted", "pipeline", "realtime, audit"],
    ["command.confirmed", "API (Confirm)", "executor, audit"],
    ["customer.created, invoice.created, invoice.discounted, invoice.cancelled, payment.recorded, stock.updated, expense.recorded", "executor", "notification, realtime, audit"],
    ["reminder.requested, message.requested", "executor", "notification, audit"],
    ["notification.created", "notification", "realtime, audit"],
    ["command.executed", "executor", "realtime, audit"],
    ["message.sent, message.read, invoice.responded", "API (chat and bill answers)", "realtime, audit"],
    ["awaaz.dlq", "any consumer after three failed attempts", "kept for inspection"]], [7.2, 4.6, 4.4], 9)
h2("Redis caching design")
para("The dashboard summary (today's sales, money received, pending dues, top debtors and commands awaiting confirmation) is cached for 60 seconds under the key t:<tenantId>:summary, so one business can never read another's cache entry. The executor deletes the key after every action that changes money or stock. If Redis is unreachable the client reports bypass and the figures are computed from MongoDB, which remains the source of truth. The response carries an X-Cache header (hit, miss or bypass) and the time taken.")
h2("Socket.IO rooms")
table("Socket.IO rooms", ["Room", "Joined by", "Receives"], [
    ["owner:<tenantId>", "Every owner socket of the business", "Command status, results, chat changes, bill answers"],
    ["customer:<tenantId>:<customerId>", "A contact's sockets, for every business that saved the number", "Bills, payments, reminders and messages from that business"],
    ["phone:<number>", "Every socket of the person with that number", "Changes in shop-to-shop conversations"]], [4.6, 6, 5.6])
para("Rooms are chosen by the server from the verified token; a client cannot ask to join a room. The admin socket joins no room.")
h2("Live chat between two businesses")
para("When shop A saves shop B's number and B saves A's, each keeps its half of the conversation in its own tenant. The figure on the next page shows a message from A reaching B: the API stores it for tenant A, produces message.sent for both tenants, and the realtime consumer tells both owner rooms. B's browser then reads the merged thread, which the API builds by opening a second tenant context for the peer, filtered to the one contact that represents A.")
wide_figure("diagrams/chatflow.png", "A chat message between two businesses", 26.5)
h2("Voice pipeline sequence")
figure("diagrams/sequence.png", "Voice pipeline sequence: upload, interpretation, confirmation and execution", 15)
h2("Data model")
para("All business collections carry a tenantId. A small global directory, CustomerLink, records which businesses have saved a phone number; it lets a person see the bills of several businesses without any query ever crossing tenants. Message stores chat lines; Invoice.acceptance records the receiver's answer; Item.aliases keeps the English translations of a stock item spoken in Urdu.")
figure("diagrams/datamodel.png", "Data model", 16)
h2("Deployment")
figure("diagrams/deployment.png", "Deployment used for development and the demonstration", 15)
para("The editable Draw.io sources of every diagram are in docs/diagrams and are generated from one description (docs/diagrams/build.mjs), so the PNG and the Draw.io file never disagree.")
table("Technology stack", ["Component", "Version", "Licence", "Role"], [
    ["Node.js", "24", "MIT", "API, Socket.IO and consumers"], ["Express", "5", "MIT", "HTTP API"], ["React / Vite", "19 / 8", "MIT", "Web interface"],
    ["MongoDB", "8.0", "SSPL", "Data store (required by the course)"], ["Mongoose", "9", "MIT", "Models and tenant plugin"],
    ["Apache Kafka", "3.9.0 (KRaft)", "Apache 2.0", "Event streaming"], ["kafkajs", "2.2", "MIT", "Kafka client"],
    ["Redis / ioredis", "7.2 / 5", "BSD-3 / MIT", "Summary cache"], ["Socket.IO", "4.8", "MIT", "Real-time updates"],
    ["Ajv", "8", "MIT", "JSON schema validation"], ["pino", "10", "MIT", "Structured logs"], ["prom-client", "15", "Apache 2.0", "Metrics"],
    ["FastAPI / uvicorn", "0.11x / 0.3x", "MIT / BSD", "AI service"],
    ["Vitest / Supertest / Playwright", "current", "MIT / MIT / Apache 2.0", "Testing"]], [5, 3, 3.6, 4.6])

# ---------------------------------------------------------------- 3
h1("AI Pipeline Design")
h2("Four stages")
table("Pipeline stages", ["Stage", "Input → output", "Implementation"], [
    ["(a) Speech-to-text", "Audio → text in the owner's language", "faster-whisper with Whisper large-v3-turbo"],
    ["(b) Translation", "Local text → English", "NLLB-200 distilled 600M through CTranslate2"],
    ["(c) Understanding", "English → list of intents and details", "qwen3:4b in Ollama with structured JSON output; rule interpreter as fallback"],
    ["(d) Validation", "Model output → safe actions", "Grounding guard, strict JSON schema (Ajv), customer resolution, chat context, Urdu item names"]], [3.4, 5, 7.8])
h2("Model selection and licences")
table("Models and services", ["Model / tool", "Version", "Licence", "Why chosen"], [
    ["Whisper large-v3-turbo", "CTranslate2 conversion", "MIT", "Covers Urdu, Punjabi, Pashto and Sindhi; fast enough for a 4 GB GPU"],
    ["faster-whisper", "1.2.1", "MIT", "Several times faster than the reference implementation; int8"],
    ["NLLB-200 distilled 600M", "int8 conversion", "CC BY-NC 4.0", "Dedicated low-resource translation (Urdu, Pashto, Sindhi); runs on CPU"],
    ["CTranslate2", "4.x", "MIT", "Efficient inference engine"],
    ["Qwen3 4B", "qwen3:4b (Q4)", "Apache 2.0", "Open licence, fits the GPU, follows a JSON schema"],
    ["Ollama", "local server", "MIT", "Local model server, no paid API"],
    ["Groq free tier (optional)", "whisper-large-v3, llama-3.3-70b", "Free tier", "Alternative for machines without a GPU; disabled by default"]], [4, 3.2, 2.6, 6.4])
para("Two licence decisions are worth recording. The 3 billion parameter Qwen2.5 model was rejected after checking that it is released under a research-only licence. NLLB-200 is free and its weights are open, but CC BY-NC 4.0 forbids commercial use; it is acceptable for this academic project and would have to be replaced before any commercial deployment.")
h2("Language handling")
table("How each language is processed", ["Language", "Whisper setting", "NLLB source", "Remark"], [
    ["Urdu", "ur", "urd_Arab", "Best supported"],
    ["Punjabi", "ur", "urd_Arab", "Whisper writes Punjabi in Gurmukhi, unreadable for most Pakistani users, so Urdu decoding is used"],
    ["Pashto", "ps", "pbt_Arab", "Native support in both models"],
    ["Sindhi", "sd", "snd_Arab", "Native support in both models"],
    ["Saraiki", "ur", "urd_Arab", "No model support; treated as the closest language, lowest expected accuracy"]], [2.4, 2.6, 2.4, 8.8])
h2("Action catalogue")
para(f"The catalogue is the complete list of things the system can do: **{sum(a['kind'] == 'write' for a in catalogue)} actions** that change data and **{sum(a['kind'] == 'query' for a in catalogue)} questions**. Anything else is answered with “I cannot do this yet” and logged. Each entry has a description (also given to the language model), a strict JSON schema and an implementation.")


def params(schema):
    req = set(schema.get("required", []))
    return ", ".join(k + ("*" if k in req else "") for k in schema["properties"]) or "none"


table("Action catalogue (* = required parameter)", ["Intent", "Type", "Meaning", "Parameters"],
      [[a["name"], a["kind"], a["description"], params(a["schema"])] for a in catalogue], [3.8, 1.5, 7, 3.9], 9)
h2("JSON schemas")
para("All 19 schemas set additionalProperties to false, so an unexpected field rejects the whole action. Three of them are printed below from the running code; the rest are in server/src/catalogue/actions.js and their parameters are listed in the catalogue table above.")
for a in [a for a in catalogue if a["name"] in ("create_invoice", "record_payment", "add_stock")]:
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(3)
    r = p.add_run(f"{a['name']}: ")
    r.bold, r.font.size = True, Pt(9)
    j = p.add_run(json.dumps(a["schema"], separators=(",", ":"), ensure_ascii=False))
    j.font.name, j.font.size = "Consolas", Pt(7.5)
h2("Open-ended speech")
table("How difficult sentences are handled", ["Situation", "Behaviour"], [
    ["Several instructions in one sentence", "Each becomes its own action; all are shown and confirmed together"],
    ["Self-correction (“no, make it 6,000”)", "Only the corrected value is used, also when said as a second recording"],
    ["Question instead of command", "Handled by the query actions and answered from the database"],
    ["Missing amount or name", "Status needs_info; the card names what is missing and offers the microphone"],
    ["Two contacts with one name, or a misheard name", "Status needs_choice; the owner taps one, adds a new contact, or opens the full contact list from the name on the card"],
    ["Spoken inside a contact's chat", "The chat's contact is used; a clear “make a bill” with one amount is kept even if translation garbles the rest"],
    ["Stock spoken in Urdu", "The item keeps the owner's word (چائے, چینی); the English translation is stored as an alias"],
    ["Unrelated or impossible request", "Status unsupported; honest message; kept in history and audit log"],
    ["Unclear audio or low confidence", "Status unclear; the owner is asked to repeat"],
    ["Language model unavailable", "A deterministic rule interpreter takes over"]], [6, 10.2])
h2("The grounding guard")
para("Language models sometimes invent plausible values. Before validation, every amount, quantity, price, phone number and customer name returned by the model is checked against what was actually said. A value that does not appear is removed, which turns a potential wrong invoice into a question to the owner.")
code("server/src/pipeline/understand.js", "export function ground", 20, "Grounding guard")
h2("Keeping stock names in the owner's words")
para("Translation renders the same Urdu word differently from one sentence to the next: چینی became “sugar” in one sentence and “Chinese” in another, which would have produced two stock lines for one item. When a stock command is spoken in a Perso-Arabic script, the item name is now taken from the transcript itself by removing number words, units and stock verbs; the English translation is kept as an alias. Lookups match the name or any alias, and an older English item is renamed to the Urdu word the first time it is spoken.")
code("server/src/pipeline/itemNames.js", "export function spokenItemName", 22, "Picking the item name out of an Urdu stock sentence")

h2("Evaluation")
para("Understanding accuracy counts a command as correct only if the number of actions, every intent, the customer name and every number are right. Stage (c) was measured on the 14 test sentences in English; the sentences include six that are not based on the examples in the project description.")
rows = []
for r in results("english") + results("urdu-text"):
    for g in r["groups"]:
        label = "English text → understanding" if r["mode"] == "english" else "Written Urdu → translation → understanding"
        rows.append([label, r["interpreter"], f"{g['correct']}/{g['total']}", f"{g['correct'] / g['total']:.0%}", f"{g['seconds']:.1f}"])
llama = ROOT / "eval" / "results" / "llama-english.txt"
if llama.exists() and "| english |" in llama.read_text(encoding="utf-8"):
    cells = md_table(llama.read_text(encoding="utf-8"))[-1]
    rows.append(["English text → understanding", "ollama llama3.1:latest (comparison)", f"{cells[2]}/{cells[1]}", cells[3], cells[5]])
table("Measured accuracy without audio", ["Test", "Interpreter", "Correct", "Accuracy", "Avg s"], rows, [6, 5, 1.7, 1.9, 1.4])
para("These figures must be read carefully. The set is small, the sentences are clean text, and the rule interpreter was corrected after it first failed two of them, so its score is not an independent measurement. They show that the understanding stage works; they do not show how well speech in the five languages is recognised.")
text_runs = results("urdu-text")
if text_runs:
    failures = [row for row in text_runs[0]["groups"][0]["rows"] if not row["ok"]]
    if failures:
        source = {c["id"]: c for c in json.loads((ROOT / "eval" / "commands.json").read_text(encoding="utf-8"))}
        para("The run on written Urdu exercises the real translation model, and its failures are the most useful finding of the evaluation:")
        table("Failures in the written-Urdu run", ["ID", "Intended meaning", "What the translator produced"],
              [[f["id"], source[f["id"]]["english"], f["english"]] for f in failures], [1.2, 7.4, 7.6])
        para("All of them arise in translation: a personal name read as an ordinary word, a changed vowel in a name (Bilal and Balal), a number word with a second meaning, and a phone number spoken as words. The confirmation step exists for this: the owner sees the name and the amount before anything happens, and can now replace a misheard name from the full contact list with one tap.")

h2("Stock sentences through the real models")
para("To give owners reliable phrasing for stock, a set of written Urdu stock sentences was passed through the real NLLB-200 translation and qwen3:4b on 22 December 2026. The table shows representative results, including the final Urdu item name.")
table("Written Urdu stock sentences (NLLB-200 + qwen3:4b)", ["Sentence", "Understood as", "Result"], [
    ["سٹاک میں بیس کلو چینی ڈال دو، ایک سو ساٹھ روپے کلو", "add_stock چینی (alias sugar) 20 @ 160", "Correct"],
    ["چینی کے بیس تھیلے آئے ہیں، 160 روپے والے", "add_stock چینی (alias Chinese) 20 @ 160", "Correct after the alias change"],
    ["پچاس پیکٹ چائے سٹاک میں ڈال دو", "add_stock چائے (alias tea) 50", "Correct"],
    ["آٹے کے دس تھیلے آئے ہیں، دو ہزار روپے والے", "add_stock آٹے (alias flour) 10 @ 2000", "Correct"],
    ["سٹاک میں سے 3 تھیلے آٹا نکال دو", "remove_stock آٹا (alias flour) 3", "Correct (same item via alias)"],
    ["دھاگے کی سو ریلیں آئی ہیں، 25 روپے والی", "add_stock دھاگے (alias thread) 100 @ 25", "Correct"],
    ["چائے کا ریٹ 450 روپے کر دو", "set_price چائے 450", "Correct"],
    ["چینی کی قیمت ایک سو اسی روپے کر دو", "set_price sugar 100", "Wrong: اسی (80) translated as “same”"],
    ["چائے کی قیمت ساڑھے چار سو روپے کر دو", "set_price tea, amount missing", "Asked again (needs_info)"],
    ["شکر کے بیس کلو آئے ہیں", "unsupported (“thanks”)", "Honest refusal"],
    ["سٹاک میں سو دھاگے ڈال دو", "add_stock without a name", "Asked again (needs_info)"]], [6.2, 5.8, 4.2], 8.5)
para("The pattern is clear: round amounts and the form “سٹاک میں … ڈال دو” are reliable; compound number words such as ایک سو اسی and ساڑھے are the main risk, and in every failure the card shows the wrong or missing value before anything is saved.")

h2("Smoke test with synthetic speech")
para("To check that the complete chain runs on real audio, the 14 Urdu sentences were synthesised with the open MMS text-to-speech model (facebook/mms-tts-urd-script_arabic) and processed by Whisper on the GPU, NLLB-200 and qwen3:4b. **This is not an evaluation of human speech**: the voice is robotic and only Urdu was tested.")
table("Synthetic Urdu speech through the full pipeline", ["Measure", "Result"], [
    ["Word error rate of the transcripts", "25%"], ["Commands with the correct action and numbers", "4 of 14"],
    ["Time per command after the models are loaded", "about 2 to 7 seconds"], ["First command (model loading)", "about 23 seconds"]], [9, 7])
para("Most transcripts were close, but small errors changed the meaning after translation: “بل” (bill) was heard as “قبل” (before), and “تین ہزار” (three thousand) became one thousand. Both are visible on the confirmation screen, but a plausible wrong amount is the most serious risk found.")

h2("Per-language evaluation on recorded speech")
audio = results("audio")
lang_names = {"ur": "Urdu", "pa": "Punjabi", "ps": "Pashto", "sd": "Sindhi", "skr": "Saraiki"}
measured = {g["language"]: g for r in audio for g in r["groups"]}
table("Per-language evaluation on recorded speech", ["Language", "Recordings", "Word error rate", "Understood correctly", "Avg seconds"], [
    [lang_names[c], measured[c]["total"], "-" if measured[c]["wer"] is None else f"{measured[c]['wer']:.0%}",
     f"{measured[c]['correct']}/{measured[c]['total']}", f"{measured[c]['seconds']:.1f}"] if c in measured else [lang_names[c], "not yet recorded", "", "", ""]
    for c in lang_names], [3, 3.2, 3.2, 4.2, 2.6])
if not measured:
    para("**Open item.** This table needs recordings of real speakers (at least 10 per language), which cannot be produced by software for the student. The tooling is ready: record the commands listed in eval/commands.json per language as described in eval/README.md, run node eval/evaluate.mjs audio, rebuild this report, and discuss the observed failures here.")
h2("Expected failure modes")
bullets([
    "Saraiki and Punjabi are decoded as Urdu, so words that differ from Urdu are likely to be misheard or mistranslated.",
    "Personal names can be spelled differently after translation (Ahmed, Ahmad). Name matching folds common variants, suggests similar names, and the owner can pick any contact from the card.",
    "Compound Urdu number words may be mistranslated; the confirmation card shows the amount in large digits for this reason.",
    "An unrelated request phrased like a known action can be mapped to the closest action (for example “send 5,000 to the supplier” proposed as a payment received); the owner must cancel it. Supplier payments are listed as future work."])

# ---------------------------------------------------------------- 4
h1("Implementation")
h2("Login and one-time code")
para("Everyone logs in the same way: a phone number on a large keypad, then a six-digit code. The code is generated with a cryptographic random source, stored only as an HMAC, valid for five minutes, limited to five attempts and three requests per ten minutes, and delivered through a provider interface that prints it to the server console in development. A new number creates a new business. The platform admin uses the same flow at /?as=admin and is accepted only if the number is listed in ADMIN_PHONES.")
shot("01-login-desktop.png", "Login on a desktop: the brand panel and the phone keypad", 12.5)
code("server/src/auth/otp.js", "export async function verifyOtp", 15, "OTP verification: the attempt is counted before comparing")
h2("Business profile")
para("After the first login the owner creates the profile: the business name (typed, or spoken with the microphone beside the field), owner name, city, type and colour, with a live preview. The phone number is shown read-only, because it is the login identity.")
shot("03-profile-desktop.png", "Creating the business profile", 12.5)
h2("Contacts and chats")
para("The main screen is a WhatsApp-style list of contacts with the last message, its time, unread counts and the amount each contact owes. A large button adds a contact with name, phone number and optional e-mail. On a desktop (1,000 pixels and wider) the application is laid out like WhatsApp Web: a navigation rail, the contact list and the open chat side by side.")
shot("08-contacts-desktop.png", "Contacts list on a desktop", 12.5)
para("Inside a chat the owner can type messages or press the microphone. A voice command spoken inside a chat applies to that contact, so the owner can say “make a bill of four and a half thousand for stitching” without naming anyone.")
shot("05-chat-confirm-desktop.png", "A command inside Ahmed's chat waiting for confirmation", 12.5)
h2("Confirmation")
para("After processing, the owner sees the transcript and each action with an icon, a short label in their language and the details as chips. Nothing runs until Confirm. The bar shows the remaining time before the request expires. Confirmation is an atomic database update, so double taps or parallel requests execute once.")
shot("09-card-ready.png", "Confirmation card for an Urdu invoice command (mock audio sample)", 9.5)
code("server/src/services/commands.js", "export async function confirmCommand", 19, "Atomic confirmation")
h2("Asking instead of guessing")
shot("11-card-missing.png", "Missing amount: the system asks for it", 9.5)
shot("12-card-choice.png", "Two contacts called Ahmed: the owner chooses or adds a new contact", 9.5)
para("The contact name on every card is a button. It opens a searchable list of all contacts with their numbers and balances, so a misheard name can be corrected even after the system has chosen one; choosing an existing contact also removes a previously proposed “add new contact”.")
shot("13-contact-picker.png", "Correcting the contact from the full contact list", 12.5)
code("server/src/services/commands.js", "export async function chooseCustomer", 40, "Choosing or correcting the contact of a pending command")
shot("14-card-unsupported.png", "An impossible request answered honestly", 9.5)
h2("Questions")
shot("16-card-questions.png", "Two questions asked in one Urdu sentence, with answers", 9.5)
h2("PDF bills")
para("A confirmed bill appears in the chat with WhatsApp, e-mail and PDF buttons. The bill is drawn on a canvas so that Urdu text is shaped correctly, and wrapped as a one-page A4 PDF. On a phone the share sheet sends the file itself; on a desktop the PDF is downloaded and WhatsApp or e-mail is opened with a short message, and the owner attaches the file.")
shot("06-chat-bill-desktop.png", "The bill inside the chat, with its sharing buttons", 12.5)
shot("07-bill-pdf.jpg", "The generated PDF bill", 10)
h2("Business to business")
para("When the contact's number belongs to another business on the platform, the two shops share one live conversation. A bill sent by one shop reaches the other with Accept and Reject buttons; the answer appears for the sender at once, and the bill is listed in both shops' Bills tabs (sent and received). A shop that saved the owner's number, but whom the owner has not saved, appears under the Businesses tab.")
shot("20-peer-sender-desktop.png", "Riaz Tailors sends a bill to HSN Traders", 12.5)
shot("21-peer-receiver-desktop.png", "HSN Traders receives it live, with Accept and Reject", 12.5)
code("server/src/services/chat.js", "export async function peerOf", 14, "Finding the other half of a shop-to-shop conversation")
h2("Ledgers")
para("Invoices have a number unique within the business, line items, a total, a date and a status. A payment is applied to the oldest open invoice first and updates the status; any excess is kept as an advance.")
shot("23-bills-sent-desktop.png", "Bills: statuses and the other shop's answer (Accepted)", 12.5)
code("server/src/services/business.js", "export async function recordPayment", 21, "Idempotent payment allocation")
para("Stock is shown as a table with item, quantity, price, total value and a status (in stock, low, out of stock), with totals and a search box.")
shot("18-stock-desktop.png", "Stock table", 12.5)
h2("Dashboards")
para("Every business has a dashboard with today's sales and money received, the month's sales, outstanding dues, expenses and profit, counts of contacts, unread messages, bills awaiting acceptance and low stock, a seven-day sales chart with a hover readout and a table view, the best customers and who owes money. The microphone and the command history are on the same page.")
shot("17-dashboard-desktop.png", "Business dashboard", 12.5)
para("The platform admin sees every business, its contacts with their numbers, which contacts have an account or are themselves businesses, and who has talked to whom, as a tree. Only counts and times are shown, never message text.")
shot("25-admin-tree.png", "Admin: who has talked to whom", 12.5)
h2("Phone layout")
para("Below 1,000 pixels the same application switches to a single-column phone layout with a floating tab bar; the dashboard and stock table were also checked at phone width.")
pair("v2/28-contacts-phone", "v2/29-chat-phone", "Contacts on a phone", "A chat on a phone", 5.6)
h2("Events, caching and real time")
para("Kafka consumers are idempotent: each event has an id, a completed event is recorded per consumer group, and the handlers themselves use keys so that a repeat after a crash changes nothing twice. A failing event is retried three times and then published to awaaz.dlq.")
code("server/src/bus/consume.js", "export async function deliver", 29, "Idempotency, retry and dead-letter handling")
para("Testing against a freshly created broker exposed a real fault: the first consumer group joins were refused while Kafka was still creating its offsets topic, and some consumers stopped permanently. The bus now replaces any stopped consumer and reports Kafka as healthy only when every group has joined. After an unclean stop, Kafka waits for the old members' session timeout (up to two minutes) before the groups join again; the console reports this progress.")
h2("Start-up status and health")
para("When the server starts, the console prints which parts are running: the web and API address, MongoDB, Kafka, Redis, the speech service and Ollama. Kafka and Redis connect in the background, and every later change (joined, stopped) is printed with the time. The figure is the real output of a run with Kafka and Redis in Docker.")
shot("32-console.png", "Server console: start-up status with Kafka and Redis running", 12.5)
h2("Logging and monitoring")
para("Logs are structured JSON (pino). Each request receives a request id that is returned in the x-request-id header and travels inside every Kafka event, so one command can be followed from the API through all consumers. Transcripts and phone numbers are redacted. Prometheus metrics for request latency, consumer outcomes, pipeline stage times and cache results are exposed at /metrics to the internal network only, and /api/health reports MongoDB, Kafka and Redis.")

# ---------------------------------------------------------------- 5
h1("Multi-Tenancy and Security")
h2("Tenant isolation")
para("One shared database is used with a tenant key. The rule is enforced in **one place**, a Mongoose plugin applied to every tenant schema. It reads the tenant from an AsyncLocalStorage context that is filled only from the verified JWT (for HTTP) or from the event envelope (for consumers). Without a context every read and write throws. Unsafe operations such as insertMany and bulkWrite are refused, and unique indexes include tenantId.")
code("server/src/db/tenantPlugin.js", "export function tenantPlugin", 40, "The tenant plugin")
h2("Crossing tenants safely")
para("Shop-to-shop conversations and contact accounts need data from more than one business. Enforcement is never switched off for this. The global CustomerLink directory and the businesses' owner phone numbers say which tenants are involved; the code then opens a separate tenant context for each one with runWithContext and reads only the documents of the single contact that stands for the other side. A business is treated as a peer only when its owner phone equals the contact's phone, which comes from the verified login, and both shops have saved each other.")
h2("Authentication and authorisation")
bullets(["Access tokens last 15 minutes and are held in memory only.",
         "Refresh tokens last 7 days, are stored in httpOnly SameSite=Strict cookies and are single use (rotation).",
         "Owner, customer and admin routes require the matching role; admin tokens are issued only to allow-listed numbers.",
         "Socket.IO connections are authenticated and the server chooses the rooms; clients cannot request one."])
h2("Hardening")
bullets(["helmet with a strict Content Security Policy, frame blocking, no-sniff, cross-origin policies and Permissions-Policy",
         "CORS restricted to the application origin; API responses are not cacheable",
         "Rate limits: global, authentication, voice commands per tenant, chat messages per tenant and per contact",
         "Request bodies limited to 20 kB; audio limited in size, duration and file signature; chat messages to 1,000 characters",
         "Secrets only from environment variables; production refuses to start without them",
         "Model output is never executed: only validated catalogue actions, after confirmation"])
h2("Threat model")
table("Threats and mitigations", ["Threat", "Mitigation", "Residual risk"], [
    ["Guessing the one-time code", "5 attempts, 3 codes per 10 minutes, hashed, expiry", "SIM takeover is outside the application"],
    ["Reading another business's data", "Tenant plugin, token-only tenant, isolation tests", "New models must use the plugin"],
    ["Pretending to be another shop in chat", "Peer identity from the verified phone of the logged-in owner; both sides must have saved each other", "A shop that saves a wrong number messages that number's owner"],
    ["Admin data exposure", "Allow-list, separate role, no message text in the admin API", "Admin sees all phone numbers"],
    ["Forged or replayed tokens", "HS256 pinned, short life, rotating refresh", "A stolen access token works up to 15 minutes"],
    ["Cross-site scripting", "React escaping, CSP without inline scripts", "Low"],
    ["Cross-site request forgery", "Bearer tokens; SameSite=Strict cookie", "Low"],
    ["Malicious upload", "Size limit, signature check, never executed, deleted", "Decoder vulnerabilities"],
    ["Prompt injection through speech", "Fixed catalogue, schema, grounding, confirmation", "Owner may confirm without reading"],
    ["Duplicate or replayed events", "Event ids, idempotency keys", "Low"],
    ["Denial of service", "Rate limits, small bodies", "Single instance has limited capacity"],
    ["Data leak through logs", "Redaction and masking", "New log statements need review"]], [4.2, 7.2, 4.8], 9)
h2("Audio retention policy")
para("Raw audio is deleted as soon as the pipeline has processed it, including when processing fails. A sweeper removes any file older than ten minutes. Transcripts are kept as the business's command history.")
h2("OWASP ZAP baseline scan")
before, after = zap("before"), zap("after")
para("The baseline scan was run with the official ZAP container (ghcr.io/zaproxy/zaproxy:stable). “Before” is a temporary copy of the application with the security middleware removed; “after” is the current application, re-scanned on 22 December 2026 after the chat, PDF, dashboard and admin features were added. Neither run reported a failure-level alert; the current scan passed 65 rules with 3 warnings.")
table("ZAP alerts before and after hardening", ["Alert", "Risk", "Before", "After"],
      [[n, (before.get(n) or after.get(n))[0], before.get(n, ("", "-"))[1], after.get(n, ("", "-"))[1]] for n in sorted(set(before) | set(after))], [9.2, 3, 2, 2])
table("Justification of remaining alerts", ["Alert", "Justification"], [
    ["Information disclosure: suspicious comments", "A keyword match inside the minified third-party JavaScript bundle; it contains no secret or internal detail."],
    ["Storable and cacheable / non-cacheable content", "Static assets are meant to be cached. API responses send Cache-Control: no-store."],
    ["Modern web application", "Informational: the scanner notes that this is a single-page application."]], [5.5, 10.7])

# ---------------------------------------------------------------- 6
h1("Performance and Test Results")
h2("Indexes")
perf_explain = md_tables("results/explain.md")[0]
table("EXPLAIN results on 20,000 invoices across 20 tenants", perf_explain[0], perf_explain[1:], [4.6, 2, 3.8, 1.6, 1.6, 1.5, 1.1], 8)
para("Every main query, including the chat thread and the stock lookup by Urdu name or alias, uses an index that begins with tenantId, and documents examined are close to documents returned. The invoice list loads customer names with a single populate query, avoiding the N+1 problem.")
perf = md_tables("results/perf.md")
h2("Redis cache")
table("Dashboard summary: cache hit versus miss (Redis 7.2 in Docker)", perf[0][0], perf[0][1:], [5, 3, 3, 3])
para("A cache hit is about seven times faster than computing the summary from MongoDB.")
h2("Load test")
table("Load test: 20 concurrent connections, 10 seconds per endpoint (500 invoices, 50 contacts, 1,000 messages)", perf[1][0], perf[1][1:], [4.6, 2.2, 1.6, 1.9, 1.6, 1.6, 2], 9)
para("The test ran on 22 December 2026 on the development laptop (Ryzen 5 7535HS, 16 GB) with Kafka and Redis in Docker, MongoDB as a local service and rate limiting off. The cached summary and the command history are fast. The contact list is the slowest endpoint because it computes the balance, last message and unread count of every contact on each request; caching it or keeping these figures on the contact document is listed as future work. The test measures the read APIs, not the AI pipeline, whose throughput is bounded by the models.")
h2("Automated tests")
table("Test results (22 December 2026)", ["Suite", "What it covers", "Result"], [
    ["Unit (Vitest)", "Numbers, rule interpreter, validation, grounding, name matching, upload check, tenant plugin, bill fallback, Urdu item names", "31 of 31 passed"],
    ["API (Supertest)", "Authentication, every catalogue action, confirmation, expiry, contact correction, events, Kafka outage, live notifications, chats, peer threads, bill acceptance, dashboards, admin, Urdu stock", "32 of 32 passed"],
    ["Tenant isolation script", "Ten cross-tenant checks", "10 of 10 passed"],
    ["End-to-end (Playwright, Edge)", "Nine user journeys, listed below", "9 of 9 passed"]], [4.2, 8.8, 3.2])
table("End-to-end tests", ["#", "Journey"], [[i + 1, t] for i, t in enumerate([
    "Log in, submit a mock voice command, confirm, and both sides see the invoice",
    "The microphone records and uploads real browser audio",
    "Add a contact, open the chat and bill them there; download the PDF",
    "A shop owner chats with another shop that saved their number",
    "Two shops that added each other talk in one live thread",
    "A bill sent shop to shop is answered by the other shop and shows in both Bills tabs",
    "The dashboard shows the day, and the admin sees every shop and who talked to whom",
    "On a desktop screen the chat list and the open chat sit side by side",
    "A misheard name on the card is changed from the contact list"])], [1.2, 15])
table("Tenant isolation checks", ["#", "Check"], [[i + 1, c] for i, c in enumerate([
    "Tenant A cannot list B's invoices", "A cannot list B's customers", "A cannot read B's command by id", "A cannot confirm B's pending command",
    "A query without tenant context is refused", "A write without tenant context is refused", "A tenant id sent by the client is ignored",
    "A's dashboard shows none of B's money", "The same phone number is allowed once per tenant", "The customer sees each business separately"])], [1.2, 15])
para("Continuous integration (GitHub Actions) installs the three packages, runs the unit and API tests, the isolation script, builds the web application, runs the end-to-end tests in Chromium and builds the Docker image on every push and pull request.")

# ---------------------------------------------------------------- 7
h1("Deployment, Privacy, Limitations and Conclusion")
h2("Deployment and monitoring")
para("npm start brings up MongoDB, Redis and Kafka with Docker Compose, builds the web application and starts the server; docker compose --profile app up --build runs everything in containers in mock mode, and the ai profile adds the speech service. For the demonstration the laptop runs MongoDB as a local service (keeping existing data), Kafka and Redis in Docker, the AI service in a Python virtual environment and Ollama with the GPU (see the deployment diagram in Section 2). The start-up console, /api/health and /metrics support monitoring.")
h2("Privacy considerations")
bullets(["Audio is a biometric-adjacent record and is not retained.",
         "Only the data needed to run the business is stored; phone numbers are masked in logs and removed from audit entries.",
         "Chat messages stay in the two businesses' own tenants; the admin view contains counts and times, never message text.",
         "Models run locally, so speech and business data do not leave the machine. The optional Groq mode sends audio to a third party and must be disclosed to users if enabled.",
         "Recordings used for evaluation need the speaker's consent and are excluded from the repository."])
h2("Limitations")
bullets(["The per-language evaluation on recorded human speech has not been carried out yet (Section 3.12).",
         "Saraiki and Punjabi rely on Urdu models; Balochi is not supported.",
         "Compound Urdu number words (ایک سو اسی, ساڑھے) are often mistranslated.",
         "Customer names and bill items still appear in Latin script; only stock names are kept in Urdu.",
         "OTP delivery is simulated; PDF bills are shared through the device's apps and the owner presses Send.",
         "A single server instance is assumed. Several instances would need a Socket.IO Redis adapter, a per-instance realtime consumer group and shared rate-limit storage.",
         "The contact list endpoint is the slowest under load.",
         "NLLB-200's licence does not allow commercial use."])
h2("Future work")
bullets(["Record and evaluate at least ten commands per language with real speakers.",
         "Convert Urdu number words to digits before translation.",
         "Keep customer names and bill items in the owner's script, like stock.",
         "Add supplier payments, returns and purchase bills.",
         "Send PDF bills directly through the WhatsApp Business API once an account is available.",
         "Socket.IO Redis adapter and horizontal scaling."])
h2("Conclusion")
para("Awaaz Business shows that a small business can be run by voice and chat while keeping the safety properties expected of a multi-tenant web system. The central design choice is that the AI only proposes: a fixed catalogue, strict validation, a grounding guard and the owner's confirmation stand between a model and the data. On top of that core, businesses now chat with their contacts and with each other in real time and exchange PDF bills that the receiver accepts or rejects. The engineering goals are met and tested; the next step is measuring and improving speech recognition with real speakers.")
h2("References")
bullets([
    "A. Radford et al., “Robust Speech Recognition via Large-Scale Weak Supervision”, 2022. arxiv.org/abs/2212.04356",
    "NLLB Team, “No Language Left Behind: Scaling Human-Centered Machine Translation”, 2022. arxiv.org/abs/2207.04672",
    "Qwen Team, “Qwen3 Technical Report”, 2025. arxiv.org/abs/2505.09388",
    "faster-whisper. github.com/SYSTRAN/faster-whisper", "CTranslate2. github.com/OpenNMT/CTranslate2", "Ollama API. github.com/ollama/ollama/blob/main/docs/api.md",
    "Apache Kafka documentation: protocol guide. kafka.apache.org/protocol", "MongoDB wire protocol. mongodb.com/docs/manual/reference/mongodb-wire-protocol",
    "Redis serialization protocol (RESP). redis.io/docs/latest/develop/reference/protocol-spec", "Socket.IO documentation. socket.io/docs/v4",
    "RFC 6455: The WebSocket Protocol. rfc-editor.org/rfc/rfc6455", "RFC 9110: HTTP Semantics. rfc-editor.org/rfc/rfc9110",
    "M. Jones et al., RFC 7519: JSON Web Token. rfc-editor.org/rfc/rfc7519", "OWASP ZAP baseline scan. zaproxy.org/docs/docker/baseline-scan",
    "JSON Schema. json-schema.org"], "List Number")

# ---------------------------------------------------------------- 8
h1("Appendix")
h2("Repository link")
para("Repository: ______________________ (add the link after pushing the code)")
h2("Setup instructions")
for line in ["npm run setup", "copy .env.example to .env and set the secrets (and ADMIN_PHONES for the admin)", "ollama pull qwen3:4b",
             "cd ai; python -m venv .venv; .venv/Scripts/pip install -r requirements.txt", ".venv/Scripts/uvicorn main:app --port 8000",
             "npm run infra             (Kafka, Redis and MongoDB in Docker)",
             "npm start --prefix server (http://localhost:4000; the console shows the status and the OTP codes)",
             "npm test; npm run test:isolation; npm run test:e2e"]:
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(0)
    r = p.add_run(line)
    r.font.name, r.font.size = "Consolas", Pt(9.5)
h2("Reproducing the figures and measurements")
bullets(["Diagrams: node docs/diagrams/build.mjs (writes the PNG and Draw.io files).",
         "Screenshots: start the test server (cd e2e; node server.js) and run node docs/screenshots/capture.mjs.",
         "EXPLAIN: npm run explain --prefix server. Cache and load test: server/scripts/perf.sh against a server started with E2E_MODE=true RATE_LIMIT=off.",
         "ZAP: docker run ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t <url>.",
         "This report: python docs/build_report.py, then docs/finalize.ps1 to update the fields and export the PDF."])
h2("Declaration of AI assistants")
table("AI assistants used", ["Tool", "Purpose"], [
    ["Claude Code (Anthropic)", "Design of the architecture, writing the source code, tests, diagrams and interface translations, running the measurements and drafting this report"],
    ["Whisper, NLLB-200, Qwen3", "Run-time components of the product itself"]], [4.5, 11.7])

out = DOCS / "Awaaz_Business_Report.docx"
doc.save(out)
print(out)
