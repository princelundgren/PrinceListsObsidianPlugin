variable "project_id" {
  description = "Google Cloud project ID hosting the OAuth proxy."
  type        = string

  validation {
    condition     = length(trimspace(var.project_id)) > 0
    error_message = "project_id must not be empty."
  }
}

variable "region" {
  description = "Google Cloud region for Cloud Run and Artifact Registry."
  type        = string

  validation {
    condition     = length(trimspace(var.region)) > 0
    error_message = "region must not be empty."
  }
}

variable "service_name" {
  description = "Cloud Run service name."
  type        = string
  default     = "princelists-oauth-proxy"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,25}[a-z0-9]$", var.service_name))
    error_message = "service_name must be 3-27 lowercase alphanumeric/hyphen characters starting with a letter and ending with an alphanumeric character so '<service_name>-sa' stays within GCP's 30-character service account ID limit."
  }
}

variable "image" {
  description = "Full Artifact Registry container image URI (pinned by digest)."
  type        = string

  validation {
    condition     = length(trimspace(var.image)) > 0
    error_message = "image must not be empty."
  }
}

variable "google_client_id" {
  description = "Public Google OAuth 2.0 Web Application client ID."
  type        = string

  validation {
    condition     = length(trimspace(var.google_client_id)) > 0
    error_message = "google_client_id must not be empty."
  }
}

variable "custom_domain" {
  description = "Verified custom domain mapped to the Cloud Run service (e.g. auth.example.com)."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$", var.custom_domain))
    error_message = "custom_domain must be a bare lowercase hostname without scheme or path."
  }
}

variable "max_instance_count" {
  description = "Maximum Cloud Run instances."
  type        = number
  default     = 3

  validation {
    condition     = var.max_instance_count >= 1 && var.max_instance_count <= 10
    error_message = "max_instance_count must be between 1 and 10."
  }
}

variable "max_instance_request_concurrency" {
  description = "Maximum concurrent requests per Cloud Run instance."
  type        = number
  default     = 80

  validation {
    condition     = var.max_instance_request_concurrency >= 1 && var.max_instance_request_concurrency <= 1000
    error_message = "max_instance_request_concurrency must be between 1 and 1000."
  }
}

variable "artifact_registry_repository_id" {
  description = "Artifact Registry Docker repository ID."
  type        = string
  default     = "princelists-oauth-proxy"
}

variable "secret_id" {
  description = "Secret Manager secret ID holding GOOGLE_CLIENT_SECRET."
  type        = string
  default     = "google-oauth-client-secret"
}
