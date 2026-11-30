
# Day Map

Day Map is a campus event discovery and scheduling application designed for students at the University of Pennsylvania.

Our goal is to help students discover events around campus, organize their schedules, and answer one important question:

**"Can I actually make it?"**

Day Map combines campus events, personal schedules, building locations, and estimated travel times to help students determine whether they can attend events without conflicting with their existing commitments.

This project is being developed for **CIS 4120: Human-Computer Interaction** at the University of Pennsylvania.

## Features

### Event Discovery

- Interactive campus map showing which buildings have events today
- Search events by title, category, building, or location
- Filter events by category and by time of day
- View event details, locations, and times

### Personal Scheduling

- Start with an empty day and add or remove campus events
- Detect overlapping events and walks that are too short
- Estimate the walk between buildings
- Show whether an event fits:
  - **Fits:** Enough time to attend and walk there
  - **Tight:** Possible, with little time to spare
  - **Won't Make It:** Overlaps something on the day, or the walk does not fit
  - **Unknown:** The walk could not be calculated
- Confirm a conflict with **Add anyway**
- Suggest other events when one does not fit, and swap it in

### Campus Navigation

- Store the names and coordinates of the buildings used by today's events
- Recognize short building names such as Houston, Levine, and Towne
- Ask a Valhalla walking route for the minutes between two buildings
- Leave the walk unknown when that route does not come back, and never call an unknown walk a fit

### Calendar

- Connect Google Calendar from Profile and sync it read-only, including on app open. Setup is in [backend/GOOGLE_CALENDAR_SETUP.md](backend/GOOGLE_CALENDAR_SETUP.md)
- Show synced Google events on My Day as fixed blocks

## Technology Stack

**Backend**
- Python
- FastAPI
- SQLAlchemy
- SQLite
- Pydantic
- JWT authentication
- BeautifulSoup and Requests
- APScheduler
- Valhalla Routing API
- OpenStreetMap / Nominatim
- iCalendar

**Frontend**
- React Native
- Expo

**Event Data**
- Seven campus events written into the local database when the API starts

## Project Structure

```text
day-map/
├── backend/
│   ├── main.py
│   ├── auth.py
│   ├── database.py
│   ├── models.py
│   ├── schemas.py
│   ├── requirements.txt
│   ├── routers/
│   │   ├── planning.py
│   │   ├── community.py
│   │   ├── messaging.py
│   │   ├── calendar_files.py
│   │   └── google_calendar.py
│   ├── services/
│   │   ├── penn_events.py
│   │   ├── scheduler.py
│   │   ├── inspect_penn_event.py
│   │   ├── seed_penn_buildings.py
│   │   └── seed_missing_buildings.py
│   └── tests/
├── frontend/
├── README.md
└── .gitignore
```

The project structure may include additional backend services and routers as development continues.

## Running the Frontend

Start the API first (see [Backend Setup](#backend-setup)). The phone loads events from that API. With both on the same Wi-Fi, the app uses the computer's address on port 8000.

### Expo Go

From the frontend directory:

```bash
cd frontend
npm install
npx expo login
```

Sign in using the same Expo account used on your mobile device.

1. Install Expo Go from the App Store or Google Play Store.
2. Sign in to Expo Go.
3. Connect your phone and computer to the same Wi-Fi network.
4. Run:

```bash
npx expo start
```

5. Scan the QR code using your phone.

On iPhone, use the Camera app. On Android, use the scanner inside Expo Go.

### Xcode Simulator

1. Install Xcode from the Mac App Store.
2. Open Xcode once to finish setup.
3. From the frontend directory, run:

```bash
npx expo start
```

4. Press `i` to launch the iOS Simulator.

If the simulator does not start, run:

```bash
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
```

## Backend Setup

### 1. Create a Virtual Environment

Navigate to the backend directory:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
```

On Windows:

```bash
.venv\Scripts\activate
```

If a virtual environment already exists, activate it without recreating it.

### 2. Install Dependencies

```bash
pip install -r requirements.txt
```

### 3. Configure Environment Variables

Copy the example file. The server loads `backend/.env` on startup.

```bash
cp .env.example .env
```

Generate a signing key and set `DAYMAP_SECRET_KEY` in that file:

```bash
python3 -c 'import secrets; print(secrets.token_hex(32))'
```

Keep the same key across restarts. A variable exported in the terminal is used in place of the value in the file. Walking routes use the public Valhalla server unless `DAYMAP_VALHALLA_URL` is set.

Never commit secret keys or `.env` files to GitHub.

### 4. Start the Backend

From the backend directory, in its own terminal:

```bash
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

`--host 0.0.0.0` lets a phone on the same Wi-Fi reach the API. On this computer the API is at:

http://127.0.0.1:8000

Interactive API documentation:

http://127.0.0.1:8000/docs

Health check:

http://127.0.0.1:8000/health

Starting the API creates `backend/daymap.db` when that file is missing. It writes today's seven campus events and the buildings they use: Houston Hall, Huntsman Hall, Towne Building, Van Pelt Library, and Levine Hall. A new account starts with an empty day. The database file stays on that computer and is not committed.

## Importing Penn Engineering Events

The seven events written at startup are enough to use the map. This importer adds events from the Penn Engineering Events Calendar on top of those.

The importer retrieves available event information, including:

- Event title
- Description
- Location
- Start and end times
- Source URL
- External source identifier

Imported events are automatically approved and existing events are updated rather than duplicated.

To run the importer manually:

```bash
python -m services.penn_events
```

**Note:** The original importer relied on an administrator account with ID 2. This dependency should be verified before running the importer on a fresh database.

### Automatic Event Refresh

Scheduled event imports can be enabled using:

```bash
export DAYMAP_ENABLE_SCHEDULER=1
export DAYMAP_EVENT_REFRESH_HOURS=1
uvicorn main:app
```

This configuration requests hourly refreshes.

The backend must remain running for automatic refresh to work. Avoid running duplicate schedulers across multiple server processes.

## Campus Building Setup

The five buildings used by today's events are written when the API starts. The commands below add a wider campus list, which walking times can use once those buildings are saved.

To preview building coordinates:

```bash
python -m services.seed_penn_buildings --preview
python -m services.seed_missing_buildings --preview
```

To save them:

```bash
python -m services.seed_penn_buildings --apply
python -m services.seed_missing_buildings --apply
```

The building database includes locations such as:

- Houston Hall
- Huntsman Hall
- Van Pelt Library
- Levine Hall
- Towne Building
- College Hall
- Fisher Fine Arts Library
- Williams Hall
- David Rittenhouse Laboratory
- Singh Center for Nanotechnology
- Penn Museum
- Meyerson Hall
- Hill College House
- Annenberg Center

Coordinates should be verified before relying on them for travel estimates.

## API Endpoints

The backend provides REST endpoints for authentication, event discovery, scheduling, routing, recommendations, and networking.

### Authentication and Profiles

| Method | Endpoint | Description |
|---|---|---|
| POST | `/auth/register` | Register a user |
| POST | `/auth/login` | Log in and receive a JWT |
| GET | `/users/me` | Retrieve the current user |
| PATCH | `/users/me` | Update the current user |
| GET | `/users/me/travel-preferences` | Retrieve travel preferences |
| PUT | `/users/me/travel-preferences` | Update travel preferences |

### Events

| Method | Endpoint | Description |
|---|---|---|
| GET | `/events` | Retrieve approved events |
| POST | `/events` | Submit an event |
| GET | `/admin/events/pending` | View pending events |
| PATCH | `/admin/events/{event_id}/approve` | Approve an event |
| PATCH | `/admin/events/{event_id}/reject` | Reject an event |
| GET | `/users/me/saved-events` | Retrieve saved events |
| POST | `/users/me/saved-events/{event_id}` | Save an event |
| DELETE | `/users/me/saved-events/{event_id}` | Remove a saved event |

Event filtering supports search, category, date ranges, and upcoming events.

Example:

```text
GET /events?search=AI&category=Engineering&upcoming=true
```

### Scheduling

| Method | Endpoint | Description |
|---|---|---|
| GET | `/schedule` | Retrieve the user's schedule |
| POST | `/schedule/check-conflict` | Check scheduling conflicts |
| POST | `/schedule/events` | Add an event to the schedule |
| DELETE | `/schedule/events/{event_id}` | Remove a scheduled event |

### Buildings and Routing

| Method | Endpoint | Description |
|---|---|---|
| GET | `/buildings` | Retrieve campus buildings |
| GET | `/routes/estimate` | Estimate travel between locations |
| POST | `/routes/estimate` | Estimate a route using coordinates |

The available routing endpoints and request formats can be confirmed in Swagger.

### Discovery and Recommendations

| Method | Endpoint | Description |
|---|---|---|
| GET | `/discovery/recommendations` | Recommend events |
| GET | `/discovery/free-time` | Find available time windows |
| GET | `/discovery/feasibility/{event_id}` | Check event feasibility |
| GET | `/discovery/alternatives/{event_id}` | Find alternative events |
| POST | `/discovery/swap/{event_id}` | Swap scheduled events |
| GET | `/discovery/reminders` | Retrieve upcoming reminders |

### Community and Networking

| Method | Endpoint | Description |
|---|---|---|
| PUT | `/events/{event_id}/rsvp` | RSVP to an event |
| DELETE | `/events/{event_id}/rsvp` | Remove an RSVP |
| GET | `/events/{event_id}/attendees` | Retrieve visible attendees |
| GET | `/events/{event_id}/networking` | Discover event networking |
| PUT | `/users/me/public-profile` | Update public profile |
| GET | `/users/{user_id}/public-profile` | View public profile |

Additional endpoints support friend requests and blocking.

### Messaging

| Method | Endpoint | Description |
|---|---|---|
| POST | `/messages/conversations` | Start a conversation |
| GET | `/messages/conversations` | List conversations |
| GET | `/messages/conversations/{id}` | Retrieve messages |
| POST | `/messages/conversations/{id}` | Send a message |

Messaging permissions depend on friendship or mutual event-networking eligibility.

### Calendar Files

| Method | Endpoint | Description |
|---|---|---|
| POST | `/calendar-files/import` | Import an `.ics` file |
| GET | `/calendar-files/export` | Export a calendar file |

For complete request bodies, parameters, and response formats, use the FastAPI Swagger documentation.

## Scheduling Conflict Detection

One of Day Map's main features is determining whether a student can realistically attend an event.

The backend considers:

1. The event's start and end times.
2. Existing scheduled commitments.
3. Travel time from the previous commitment.
4. Travel time to the next commitment.
5. A five-minute buffer after the walk.

Events can be classified as:

- **Fits:** The event can be attended without a detected conflict.
- **Tight:** The schedule is feasible but has limited spare time.
- **Won't Make It:** The event conflicts with another commitment or travel requirements.
- **Unknown:** The system cannot reliably determine feasibility.

If an event conflicts with the day, the app shows **Scheduling conflict**. **Add anyway** is what puts it on the day. The gray **+** does not.

## Authentication

Protected API endpoints require a JWT access token:

```text
Authorization: Bearer YOUR_ACCESS_TOKEN
```

Tokens are returned after a successful login.

Administrator endpoints require administrator permissions.

## Frontend Integration

The Expo app already uses this API for sign-in, the campus map, event details, My Day, walking times, conflict warnings, Add anyway, and swaps. On a phone, start the API with `--host 0.0.0.0` and run Expo from `frontend/` so the app can reach port 8000 on that computer.

Still API-only, with no screen yet:

- RSVPs and attendee lists
- Networking and messaging
- Free-time discovery
- Upcoming-event reminders

## Testing

Run the included discovery unit tests:

```bash
cd backend
source .venv/bin/activate
python -m unittest discover -s tests -v
```

Then test the full application workflow:

1. Register and log in.
2. Import and retrieve campus events.
3. Verify campus buildings and travel estimates.
4. Add events and commitments to a schedule.
5. Test conflict warnings and Add Anyway.
6. Retrieve recommendations and free-time opportunities.
7. Test alternatives and schedule swaps.
8. RSVP and view attendee information.
9. Test friends, networking, and private messaging.
10. Import and export calendar files.
11. Retrieve upcoming reminders.
12. Connect and test the frontend.

These features have been implemented in backend code but have not all been verified end to end.

## Remaining Work

### Frontend

Sign-in, the map, event details, My Day, walking times, and conflict swaps are connected to the API.

- RSVP and attendee screens
- Networking and messaging screens
- Free-time and reminder screens

### Google Calendar

- Configure Google Cloud credentials
- Set up OAuth consent and redirect URLs
- Connect Google Calendar accounts
- Implement and validate automatic calendar synchronization

Manual `.ics` import/export is available as a fallback.

### Notifications

- Implement push notifications or email delivery
- Schedule notification delivery
- Connect the reminder feed to the frontend notification system

### Backend Testing and Deployment

- Run full integration tests
- Verify building coordinates and walking routes
- Validate database migrations
- Confirm correct timezone handling
- Configure production security and CORS
- Add appropriate rate limiting and messaging abuse controls
- Improve routing reliability and caching
- Test all features with real event data

SQLite is currently used for local development. SQLAlchemy's `create_all` does not automatically migrate existing database columns.

## Current Development Status

The backend contains implementations for the major features described in the project portfolio, including event discovery, personal scheduling, travel feasibility, recommendations, calendar files, RSVP, and networking.

The map, My Day, and conflict flow are connected to this API. RSVPs, networking, messaging, reminders, Google Calendar setup, and push notifications are still open.

## Team Responsibilities

**Backend:** API development, event importing, scheduling logic, routing, recommendations, database functionality, and backend testing.

**Frontend:** React Native interface, campus map, event discovery screens, daily timeline, conflict visualization, and integration with backend endpoints.

**Google Calendar Integration:** Google Cloud configuration, OAuth, calendar synchronization, and related integration testing.

The team will collaborate on end-to-end testing, bug fixes, and preparation for the final demonstration.
