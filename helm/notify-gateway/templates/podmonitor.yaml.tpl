{{- if .Values.podMonitor.enabled }}
apiVersion: monitoring.coreos.com/v1
kind: PodMonitor
metadata:
  name: {{ include "notify-gateway.fullname" . }}
  labels: {{ include "notify-gateway.labels" . | nindent 4 }}
spec:
  selector:
    matchLabels: {{ include "notify-gateway.selectorLabels" . | nindent 6 }}
  podMetricsEndpoints:
    - port: http
      path: /metrics
      interval: {{ .Values.podMonitor.interval }}
{{- end }}
