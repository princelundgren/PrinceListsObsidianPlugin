output "service_url" {
  description = "Default Cloud Run service URL."
  value       = google_cloud_run_v2_service.proxy.uri
}

output "callback_url" {
  description = "Configured Google OAuth redirect URI."
  value       = local.callback_url
}

output "artifact_registry_repository" {
  description = "Artifact Registry Docker repository path."
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.proxy.repository_id}"
}

output "domain_mapping_records" {
  description = "DNS records required for the Cloud Run custom domain mapping."
  value       = google_cloud_run_domain_mapping.proxy.status[0].resource_records
}
