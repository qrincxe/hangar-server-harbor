# Panel service + node agent binaries (served to remote nodes from /downloads).
FROM golang:1-alpine AS build
ENV GOTOOLCHAIN=auto CGO_ENABLED=0
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN go build -trimpath -ldflags="-s -w" -o /out/minepanel ./cmd/minepanel \
 && GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o /out/assets/minepanel-agent-linux-amd64 ./cmd/minepanel-agent \
 && GOOS=linux GOARCH=arm64 go build -trimpath -ldflags="-s -w" -o /out/assets/minepanel-agent-linux-arm64 ./cmd/minepanel-agent

FROM alpine:3
RUN apk add --no-cache ca-certificates tzdata
COPY --from=build /out/minepanel /usr/local/bin/minepanel
COPY --from=build /out/assets /opt/minepanel/assets
COPY installer/install-agent.sh /opt/minepanel/assets/install-agent.sh
EXPOSE 8080
CMD ["minepanel"]
