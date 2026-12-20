import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-ingress-and-multiport-service"

const config: ProblemConfig = {
  id: 194,
  slug: SLUG,
  title: "Configure Multi-Port, ExternalName Services, and Prefix Ingress",
  description:
    "In namespace edge-routing (pre-staged api-backend and web-backend Deployments), create multi-port ClusterIP Service api-svc (http 80->80, metrics 9090->80), ClusterIP Service web-svc (80->80), ExternalName Service legacy-db (db.internal.local), and Ingress shop-ingress routing shop.easyshell.local /api and /web.",
  difficulty: "hard",
  runtime: "k8s-cluster",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 768,
    cpus: 2,
    network_mode: "none",
    timeout_ms: 90_000,
  },
  tags: ["ckad", "kubernetes", "networking", "services"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Service
metadata:
  name: api-svc
  namespace: edge-routing
spec:
  type: ClusterIP
  selector:
    app: api
  ports:
    - name: http
      protocol: TCP
      port: 80
      targetPort: 80
    - name: metrics
      protocol: TCP
      port: 9090
      targetPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: web-svc
  namespace: edge-routing
spec:
  type: ClusterIP
  selector:
    app: web
  ports:
    - name: http
      protocol: TCP
      port: 80
      targetPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: legacy-db
  namespace: edge-routing
spec:
  type: ExternalName
  externalName: db.internal.local
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: shop-ingress
  namespace: edge-routing
spec:
  rules:
    - host: shop.easyshell.local
      http:
        paths:
          - path: /api
            pathType: Prefix
            backend:
              service:
                name: api-svc
                port:
                  number: 80
          - path: /web
            pathType: Prefix
            backend:
              service:
                name: web-svc
                port:
                  number: 80
EOF
sleep 2`,
    },
    {
      // Trap: api-svc missing named metrics port 9090, legacy-db missing ExternalName, shop-ingress uses Exact instead of Prefix
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Service
metadata:
  name: api-svc
  namespace: edge-routing
spec:
  type: ClusterIP
  selector:
    app: api
  ports:
    - name: http
      port: 80
      targetPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: web-svc
  namespace: edge-routing
spec:
  type: ClusterIP
  selector:
    app: web
  ports:
    - name: http
      port: 80
      targetPort: 80
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: shop-ingress
  namespace: edge-routing
spec:
  rules:
    - host: shop.easyshell.local
      http:
        paths:
          - path: /api
            pathType: Exact
            backend:
              service:
                name: api-svc
                port:
                  number: 80
          - path: /web
            pathType: Exact
            backend:
              service:
                name: web-svc
                port:
                  number: 80
EOF
sleep 2`,
    },
  ],
}

export default config
