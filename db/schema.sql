CREATE DATABASE IF NOT EXISTS mesibo_directory DEFAULT CHARACTER SET utf8mb4;
USE mesibo_directory;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  external_id VARCHAR(128) NOT NULL UNIQUE,
  phone VARCHAR(64),
  full_name VARCHAR(255),
  status ENUM('active','disabled') DEFAULT 'active',
  mesibo_user_id VARCHAR(128),
  mesibo_token TEXT,
  version BIGINT DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_status_updated (status, updated_at),
  INDEX idx_external (external_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  actor VARCHAR(255),
  action VARCHAR(255),
  user_id BIGINT,
  payload JSON,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_action_created (action, created_at)
);

