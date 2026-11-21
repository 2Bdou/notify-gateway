apiVersion: v1
kind: Service
metadata:
  name: {{ include "notify-gateway.fullname" . }}
  labels: {{ include "notify-gateway.labels" . | nindent 4 }}
spec:
  type: {{ .Values.service.type }}
  selector: {{ include "notify-gateway.selectorLabels" . | nindent 4 }}
  ports:
    - name: http
      port: {{ .Values.service.port }}
      targetPort: {{ .Values.service.targetPort }}
      protocol: TCP
