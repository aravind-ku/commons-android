# Docker: build, run and push to Docker Hub

Replace `YOUR_USER` with your Docker Hub username everywhere. Run every command in the folder that contains the `Dockerfile`.

## 1. One-time setup
```
copy docker.env.example docker.env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Open `docker.env` in Notepad and paste the long key after `ENCRYPTION_KEY=` (no quotes, no spaces). Keep a backup of that key.
`docker.env` is never copied into the image and must never be pushed anywhere.

## 2. Build the image
```
docker build -t YOUR_USER/commons:1.0.0 -t YOUR_USER/commons:latest .
```

## 3. Test it on your computer
```
docker run -d --name commons -p 3000:3000 --env-file docker.env -e HTTPS_ONLY=0 -v commons-data:/app/data -v commons-uploads:/app/uploads YOUR_USER/commons:1.0.0
```
Open http://localhost:3000. Email codes are printed in the logs while SMTP is empty:
```
docker logs -f commons
```
`HTTPS_ONLY=0` is only for plain http. Remove it (or set it to 1) when the site is served over HTTPS.

## 4. Push to Docker Hub
Create an access token at hub.docker.com -> Account settings -> Personal access tokens, then:
```
docker login -u YOUR_USER
docker push YOUR_USER/commons:1.0.0
docker push YOUR_USER/commons:latest
```

## 5. Run it on any other computer or server
```
docker pull YOUR_USER/commons:1.0.0
docker run -d --name commons --restart unless-stopped -p 3000:3000 --env-file docker.env -v commons-data:/app/data -v commons-uploads:/app/uploads YOUR_USER/commons:1.0.0
```
Copy your `docker.env` to that machine yourself (do not put it in the image).

## Same thing with docker compose
Edit the `image:` line in `docker-compose.yml`, then `docker compose up -d --build`.

## Updating later
```
docker build -t YOUR_USER/commons:1.0.1 -t YOUR_USER/commons:latest .
docker push YOUR_USER/commons:1.0.1
docker push YOUR_USER/commons:latest
docker stop commons
docker rm commons
docker run -d --name commons --restart unless-stopped -p 3000:3000 --env-file docker.env -v commons-data:/app/data -v commons-uploads:/app/uploads YOUR_USER/commons:1.0.1
```
Your database and uploads stay safe in the two volumes.

## Backup
```
docker run --rm -v commons-data:/data -v "%cd%":/backup alpine tar czf /backup/commons-data.tgz -C /data .
docker run --rm -v commons-uploads:/data -v "%cd%":/backup alpine tar czf /backup/commons-uploads.tgz -C /data .
```
(In PowerShell use `${PWD}` instead of `%cd%`.)

## Other useful commands
```
docker ps                      running containers (the STATUS column shows "healthy")
docker stop commons            stop
docker start commons           start again
docker rm -f commons           remove the container (volumes and data stay)
docker volume ls               list volumes
```

## If something goes wrong
- `ENCRYPTION_KEY is missing or invalid`: add `--env-file docker.env`, and make sure the key is exactly 64 characters.
- `port is already allocated`: use another host port, for example `-p 8080:3000`, then open http://localhost:8080.
- Cannot sign in on a server over http: add `-e HTTPS_ONLY=0`, or better, put it behind HTTPS and set `TRUST_PROXY=1`.
- Server with an ARM processor (for example Raspberry Pi or Graviton): build for both types with
  `docker buildx build --platform linux/amd64,linux/arm64 -t YOUR_USER/commons:1.0.0 --push .`
