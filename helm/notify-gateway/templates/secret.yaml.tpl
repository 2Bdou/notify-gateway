{{- if not .Values.secrets.existingSecret }}
apiVersion: v1
kind: Secret
metadata:
  name: {{ include "notify-gateway.fullname" . }}-secrets
  labels: {{ include "notify-gateway.labels" . | nindent 4 }}
type: Opaque
stringData:
  JWT_SECRET: {{ .Values.secrets.JWT_SECRET | quote }}
  KEY_HMAC_SECRET: {{ .Values.secrets.KEY_HMAC_SECRET | quote }}
  METRICS_TOKEN: {{ .Values.secrets.METRICS_TOKEN | quote }}
{{- end }}
