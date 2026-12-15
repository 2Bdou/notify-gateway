{{- if .Values.serviceAccount.create }}
apiVersion: v1
kind: ServiceAccount
metadata:
  name: {{ include "notify-gateway.serviceAccountName" . }}
  labels: {{ include "notify-gateway.labels" . | nindent 4 }}
automountServiceAccountToken: false
{{- end }}
