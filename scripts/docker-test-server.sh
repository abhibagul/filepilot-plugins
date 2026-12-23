#!/bin/bash
# A Docker test server for the Docker plugin (Ubuntu 24.04, e.g. in WSL: wsl --install -d Ubuntu-24.04).
# Run as root:  sudo bash docker-test-server.sh 'a-password' ['ssh public key']
# Makes: Docker and Compose; SSH on port 2222; the user fp (in the docker group) and fpsudo (docker
# only through sudo, no password); sample containers in every state and a Compose project (shop).
set -e
PW="${1:?give a password for the users fp and fpsudo}"
KEY="$2"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq docker.io docker-compose-v2 openssh-server >/dev/null
id fp >/dev/null 2>&1 || useradd -m -s /bin/bash fp
id fpsudo >/dev/null 2>&1 || useradd -m -s /bin/bash fpsudo
echo "fp:$PW" | chpasswd
echo "fpsudo:$PW" | chpasswd
usermod -aG docker fp
echo 'fpsudo ALL=(root) NOPASSWD: /usr/bin/docker' > /etc/sudoers.d/fpsudo
chmod 440 /etc/sudoers.d/fpsudo
if [ -n "$KEY" ]; then
  for u in fp fpsudo; do
    mkdir -p /home/$u/.ssh
    echo "$KEY" > /home/$u/.ssh/authorized_keys
    chown -R $u:$u /home/$u/.ssh
    chmod 700 /home/$u/.ssh
    chmod 600 /home/$u/.ssh/authorized_keys
  done
fi
mkdir -p /etc/ssh/sshd_config.d
printf 'Port 2222\nPasswordAuthentication yes\n' > /etc/ssh/sshd_config.d/filepilot-test.conf
systemctl disable --now ssh.socket >/dev/null 2>&1 || true
systemctl enable --now docker ssh >/dev/null
systemctl restart ssh

# The samples, as fp.
su - fp -c 'bash -s' <<'SAMPLES'
set -e
mkdir -p ~/shop/html && cd ~/shop
echo "<h1>Shop on the FilePilot test server</h1>" > html/index.html
cat > compose.yaml <<YAML
services:
  web:
    image: nginx:1.27-alpine
    restart: unless-stopped
    ports: ["8080:80"]
    volumes: ["./html:/usr/share/nginx/html:ro"]
    healthcheck: { test: ["CMD", "wget", "-qO-", "http://localhost/"], interval: 10s, timeout: 3s, retries: 3 }
    depends_on: [db]
  db:
    image: mariadb:11.4
    restart: unless-stopped
    environment: { MARIADB_ROOT_PASSWORD: "test-only-pw", MARIADB_DATABASE: shop, TZ: UTC }
    volumes: ["dbdata:/var/lib/mysql"]
  cache:
    image: redis:7-alpine
    restart: unless-stopped
volumes:
  dbdata: {}
YAML
docker compose up -d >/dev/null 2>&1
docker rm -f old-worker paused-app crashy sick >/dev/null 2>&1 || true
docker run -d --name old-worker busybox sh -c 'echo done; exit 0' >/dev/null
docker run -d --name paused-app --restart unless-stopped busybox sleep 100000 >/dev/null
sleep 1 && docker pause paused-app >/dev/null
docker run -d --name crashy --restart unless-stopped busybox sh -c 'echo starting; echo oops >&2; exit 1' >/dev/null
docker run -d --name sick --restart unless-stopped --health-cmd false --health-interval 5s --health-retries 1 busybox sleep 100000 >/dev/null
SAMPLES
echo "Ready: ssh -p 2222 fp@127.0.0.1 (or fpsudo). Containers:"
su - fp -c "docker ps -a --format '  {{.Names}}: {{.Status}}'"
