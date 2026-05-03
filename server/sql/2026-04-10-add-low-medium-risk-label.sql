ALTER TABLE predictions
MODIFY COLUMN predicted_risk_label ENUM('Low', 'Low-Medium', 'Medium', 'High') NOT NULL;
