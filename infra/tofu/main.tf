locals {
  callback_url = "https://${var.custom_domain}/oauth/google/callback"
  required_apis = toset([
    "artifactregistry.googleapis.com",
    "logging.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
  ])
}

resource "google_project_service" "required" {
  for_each           = local.required_apis
  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
}

resource "google_artifact_registry_repository" "proxy" {
  project                = var.project_id
  location               = var.region
  repository_id          = var.artifact_registry_repository_id
  description            = "Container images for the PrinceLists stateless OAuth proxy."
  format                 = "DOCKER"
  cleanup_policy_dry_run = false

  # KEEP takes precedence over DELETE, so images older than 1 day are deleted only beyond the 3 newest (3-build rollback depth).
  cleanup_policies {
    id     = "keep-recent-images"
    action = "KEEP"
    most_recent_versions {
      keep_count = 3
    }
  }

  cleanup_policies {
    id     = "delete-older-images"
    action = "DELETE"
    condition {
      older_than = "86400s"
    }
  }

  depends_on = [google_project_service.required]
}

resource "google_secret_manager_secret" "oauth_client_secret" {
  project   = var.project_id
  secret_id = var.secret_id

  replication {
    auto {}
  }

  depends_on = [google_project_service.required]
}

resource "google_service_account" "proxy" {
  project      = var.project_id
  account_id   = "${var.service_name}-sa"
  display_name = "PrinceLists OAuth proxy runtime"
}

resource "google_secret_manager_secret_iam_member" "proxy_secret_accessor" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.oauth_client_secret.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.proxy.email}"
}

resource "google_logging_project_exclusion" "exclude_ingress_requests" {
  project     = var.project_id
  name        = "${var.service_name}-exclude-ingress-requests"
  description = "Exclude Cloud Run ingress request logs so OAuth callback query strings are never retained."
  filter      = "logName=\"projects/${var.project_id}/logs/run.googleapis.com%2Frequests\" AND resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"${var.service_name}\""

  depends_on = [google_project_service.required]
}

resource "google_cloud_run_v2_service" "proxy" {
  project              = var.project_id
  name                 = var.service_name
  location             = var.region
  ingress              = "INGRESS_TRAFFIC_ALL"
  default_uri_disabled = true
  deletion_protection  = false

  template {
    service_account                  = google_service_account.proxy.email
    max_instance_request_concurrency = var.max_instance_request_concurrency
    timeout                          = "15s"

    scaling {
      min_instance_count = 0
      max_instance_count = var.max_instance_count
    }

    containers {
      image = var.image

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "256Mi"
        }
        cpu_idle          = true
        startup_cpu_boost = true
      }

      env {
        name  = "GOOGLE_CLIENT_ID"
        value = var.google_client_id
      }

      env {
        name  = "CALLBACK_URL"
        value = local.callback_url
      }

      env {
        name = "GOOGLE_CLIENT_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.oauth_client_secret.secret_id
            version = "latest"
          }
        }
      }

      startup_probe {
        http_get {
          path = "/health"
        }
      }

      liveness_probe {
        http_get {
          path = "/health"
        }
      }
    }
  }

  depends_on = [
    google_project_service.required,
    google_secret_manager_secret_iam_member.proxy_secret_accessor,
    google_logging_project_exclusion.exclude_ingress_requests,
  ]
}

resource "google_cloud_run_v2_service_iam_member" "public_invoker" {
  project  = var.project_id
  location = google_cloud_run_v2_service.proxy.location
  name     = google_cloud_run_v2_service.proxy.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

resource "google_cloud_run_domain_mapping" "proxy" {
  project  = var.project_id
  location = var.region
  name     = var.custom_domain

  metadata {
    namespace = var.project_id
  }

  spec {
    route_name = google_cloud_run_v2_service.proxy.name
  }

  depends_on = [google_cloud_run_v2_service.proxy]
}
