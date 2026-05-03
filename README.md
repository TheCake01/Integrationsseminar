# Offer Automation

## What gets started

This project starts two containers (services):

1. Frontend (web interface in your browser)
2. Backend (API, business logic, AI orchestration)

Both services are started together with Docker Compose.

## Prerequisites

You only need these two things:

1. Docker Desktop
2. An OpenAI API key

Note: The app can start without a valid OpenAI key, but AI features (text generation/embeddings) will fail.

## Step-by-step startup

### Step 1: Install and start Docker Desktop

1. Open https://www.docker.com/products/docker-desktop/
2. Download Docker Desktop for your operating system.
3. Install Docker Desktop.
4. Start Docker Desktop.
5. Wait until Docker shows a running status.

### Step 2: Open the project folder in a terminal

1. Open a terminal.
2. Change to the project folder (the folder that contains `docker-compose.yml` and this README).

Example (replace the placeholders):

```bash
cd /Users/<your-username>/.../<project-folder>
```

3. Verify you are in the correct folder with the following command:

```bash
ls
```

You should see at least `docker-compose.yml`, `app`, and `backend`.

### Step 3: Create the `.env` file

1. Stay in the project folder.
2. Create `.env` from the template with the following command:

```bash
cp env.example .env
```

### Step 4: Fill the `.env` file

1. Open `.env` in an editor.
2. Set these values - **WITHOUT** quotation marks (`JWT_SECRET` generated in the next step):

```env
OPENAI_API_KEY=your_openai_key
JWT_SECRET=your_generated_secret_value
```

3. Generate a secure secret with the following command:

```bash
openssl rand -base64 48
```

4. Copy the full output into `JWT_SECRET`.

Optional:

- `FINE_TUNED_MODEL_ID=ft:...` if you already have a fine-tuned model.

### Step 5: Start the app

Run this command in the project folder:

```bash
docker compose up --build -d
```

What this does:

1. Builds the frontend image.
2. Builds the backend image.
3. Starts both containers in the background (`-d`).

The first startup can take a few minutes.

### Step 6: Check that everything is running

1. Show container status:

```bash
docker compose ps
```

2. If everything is healthy, services should show status `Up`.
3. Open in your browser:
   - Frontend: http://localhost:3000
   - Backend health check: http://localhost:4000/health
   - Backend should show `"status": "ok"`

If the health endpoint responds, the backend is running correctly.


## Fine-Tuning

The fine-tuning helper scripts are executed in one-off Docker containers.
No local Node.js setup is required.


### Script A: Start fine-tuning job to get a fine-tuned model

Run following command in the project root folder in a terminal:

```bash
docker run --rm -it \
  --env-file .env \
  -v "$PWD":/workspace \
  -w /workspace/app \
  node:22-bookworm-slim \
  sh -lc "npm install && npx tsx ../scripts/fine-tuning/start-fine-tuning.ts"
```

This could take some minutes.

After completion:

1. Copy the printed model id of the output.
2. Set it in `.env` as `FINE_TUNED_MODEL_ID=...`.
3. Restart containers to apply the new env:

```bash
docker compose up --build -d
```

### Script B: Test inference

Run following command:
```bash
docker run --rm -it \
  --env-file .env \
  -v "$PWD":/workspace \
  -w /workspace/app \
  node:22-bookworm-slim \
  sh -lc "npm install && npx tsx ../scripts/fine-tuning/test-inference.ts"
```


## Run tests with Docker

Use following command in a terminal to run the tests.

```bash
docker run --rm -it \
  --env-file .env \
  -v "$PWD":/workspace \
  -w /workspace/backend \
  python:3.12-slim \
  sh -lc "pip install -r requirements.txt && python -m pytest"
```

## Important everyday commands

### View logs

All logs:

```bash
docker compose logs -f
```

Backend logs only:

```bash
docker compose logs -f offer-backend
```

Frontend logs only:

```bash
docker compose logs -f offer-frontend
```

### Stop the app

Stop containers:

```bash
docker compose down
```

Stop containers and remove persisted backend data:

```bash
docker compose down -v
```

Note: `-v` also deletes persisted database data.

## Troubleshooting (if something does not start)

### Problem 1: Port already in use

Symptom: startup fails with an error like `port is already allocated`.

Solution:

1. Stop local services using port 3000 or 4000.
2. Or start with alternative host ports:

```bash
BACKEND_HOST_PORT=4100 FRONTEND_HOST_PORT=3100 docker compose up --build -d
```

Then use:

- Frontend: http://localhost:3100
- Backend health: http://localhost:4100/health

### Problem 2: OpenAI errors (generation/embeddings)

Symptom: containers run, but AI features fail.

Solution:

1. Check `.env` and verify `OPENAI_API_KEY`.
2. Restart containers:

```bash
docker compose down
docker compose up --build -d
```

### Problem 3: Containers do not start cleanly

Solution, in this order:

1. Read logs:

```bash
docker compose logs -f
```

2. Recreate everything:

```bash
docker compose down -v
docker compose up --build -d
```

## Technical overview (short)

1. `offer-backend`
   - Built from `backend/Dockerfile`
   - Exposes port `4000`
   - Persists data via Docker volume `backend-data`

2. `offer-frontend`
   - Built from `app/Dockerfile`
   - Exposes port `3000`
   - Uses `NEXT_PUBLIC_API_URL` to call backend
