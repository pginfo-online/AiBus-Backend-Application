# Backend HTTP coverage

Each row shows one smoke request. Admin reads used a local super admin. Other requests omitted credentials and used empty bodies or test identifiers. A rejection proves only that particular boundary. Successful lifecycle tests are listed in [Production review](ProductionReview.md).

The input column lists fields captured from shared Zod middleware. A question mark means optional. A dash means the middleware supplied no fields. Controllers can validate additional inputs. The response column lists observed data keys, an error code or a media type. It omits values. Aliases reuse the same handlers.

| Method and path | Middleware fields | Caller | HTTP | Response |
|---|---|---|---:|---|
| `DELETE /api/v1/admin/cities/:id` |params (id)|anonymous|401|AUTH_INVALID|
| `DELETE /api/v1/admin/commissions/rules/:ruleId` |params (ruleId)|anonymous|401|AUTH_INVALID|
| `DELETE /api/v1/admin/coupons/:id` |params (id)|anonymous|401|AUTH_INVALID|
| `DELETE /api/v1/admin/system/config/:key` |params (key)|anonymous|401|AUTH_INVALID|
| `DELETE /api/v1/agents/staff/:staffId` |—|anonymous|401|AUTH_INVALID|
| `DELETE /api/v1/users/passengers/:id` |params (id)|anonymous|401|AUTH_INVALID|
| `GET /api/health` |—|anonymous|200|application/json|
| `GET /api/health/live` |—|anonymous|200|application/json|
| `GET /api/health/ready` |—|anonymous|200|application/json|
| `GET /api/v1/admin/agents` |query (page?, limit?, status?, city?, search?)|admin|200|agents, pagination|
| `GET /api/v1/admin/agents/:agentId` |params (agentId)|admin|200|id, businessName, contactPersonName, email, phone, businessAddress, city, state, pincode, logoUrl, gstNumber, panNumber, status, rejectionReason, approvedAt, approvedBy, suspendedAt, suspendedReason, createdAt, updatedAt, wallet, kycDocuments, bankAccounts, staff, _count|
| `GET /api/v1/admin/audit-logs` |query (page?, limit?, adminId?, module?, action?, resourceType?, resourceId?, startDate?, endDate?, sortBy?, sortOrder?)|admin|200|application/json|
| `GET /api/v1/admin/audit-logs/:id` |params (id)|admin|404|AUDIT_LOG_WITH_ID_':id'_NOT_FOUND_NOT_FOUND|
| `GET /api/v1/admin/audit-logs/export` |query (adminId?, module?, action?, startDate?, endDate?, format?)|admin|200|text/csv|
| `GET /api/v1/admin/bookings` |query (page?, limit?, search?, status?, operatorName?, fromCityName?, toCityName?, startDate?, endDate?, minAmount?, maxAmount?, sortBy?, sortOrder?)|admin|200|application/json|
| `GET /api/v1/admin/bookings/:id` |params (id)|admin|200|id, userId, agentId, userType, bookingNumber, status, providerName, providerHoldId, providerTicketNo, providerPnrNo, fromCityId, toCityId, fromCityName, toCityName, journeyDate, busId, tripId, pickupCode, pickupLocation, pickupTime, dropoffCode, dropoffLocation, dropoffTime, operatorName, busType, totalFare, baseFare, serviceTax, operatorGst, convenienceFee, discountAmount, paidPaymentId, ticketEnrichedAt, walletAmount, contactName, contactEmail, contactPhone, passengerContext, cancellationPolicy, pickupSnapshot, dropoffSnapshot, version, idempotencyKey, confirmedAt, cancelledAt, createdAt, updatedAt, seats, passengers, payments, ticket, cancellations, refunds, holds, providerTransactions, user|
| `GET /api/v1/admin/bookings/stats` |—|admin|200|statusDistribution, todayBookings, totalConfirmedRevenue|
| `GET /api/v1/admin/cities` |query (page?, limit?, search?, state?, active?, sortBy?, sortOrder?)|admin|200|application/json|
| `GET /api/v1/admin/cities/:id` |params (id)|admin|404|CITY_WITH_ID_':id'_NOT_FOUND_NOT_FOUND|
| `GET /api/v1/admin/commissions/rules` |query (page?, limit?, agentId?, operatorName?, isActive?)|admin|200|rules, pagination|
| `GET /api/v1/admin/coupons` |query (page?, limit?, search?, type?, status?, sortBy?, sortOrder?)|admin|200|application/json|
| `GET /api/v1/admin/coupons/:id` |params (id)|admin|200|id, code, type, value, maxDiscount, minOrderValue, status, description, termsAndConditions, usageLimit, usageLimitPerUser, usedCount, applicableRoutes, applicableOperators, validFrom, validUntil, createdBy, createdAt, updatedAt, _count|
| `GET /api/v1/admin/coupons/:id/usage` |params (id)|admin|200|application/json|
| `GET /api/v1/admin/dashboard/bookings` |query (period?, startDate?, endDate?)|admin|200|period, startDate, endDate, statusDistribution, trends, topRoutes|
| `GET /api/v1/admin/dashboard/overview` |query (period?)|admin|200|period, dateFrom, users, bookings, revenue, operations, inventory, generatedAt|
| `GET /api/v1/admin/dashboard/revenue` |query (period?, startDate?, endDate?, operatorName?)|admin|200|period, startDate, endDate, timeline, byOperator, summary|
| `GET /api/v1/admin/dashboard/system` |—|admin|200|status, services, uptime, memoryUsage, nodeVersion, timestamp|
| `GET /api/v1/admin/dashboard/users` |query (period?, startDate?, endDate?)|admin|200|period, startDate, endDate, roleDistribution, statusDistribution, registrationTrends, topUsers|
| `GET /api/v1/admin/ledger/entries` |query (page?, limit?, agentId?, bookingId?, type?, fromDate?, toDate?)|admin|200|entries, pagination|
| `GET /api/v1/admin/ledger/reconciliation` |—|admin|200|totalAgentsAudited, matchedAgents, discrepantAgents, auditTimestamp, agents|
| `GET /api/v1/admin/notifications` |query (page?, limit?, channel?, type?, status?, userId?, bookingId?, startDate?, endDate?, sortBy?, sortOrder?)|admin|200|application/json|
| `GET /api/v1/admin/notifications/:id` |params (id)|admin|404|NOTIFICATION_WITH_ID_':id'_NOT_FOUND_NOT_FOUND|
| `GET /api/v1/admin/notifications/templates` |—|admin|200|application/json|
| `GET /api/v1/admin/operators` |query (page?, limit?, search?, status?, city?, state?, sortBy?, sortOrder?)|admin|200|application/json|
| `GET /api/v1/admin/operators/:id` |params (id)|admin|404|OPERATOR_WITH_ID_':id'_NOT_FOUND_NOT_FOUND|
| `GET /api/v1/admin/operators/:id/bookings` |params (id)|admin|404|OPERATOR_WITH_ID_':id'_NOT_FOUND_NOT_FOUND|
| `GET /api/v1/admin/payment-gateways` |—|admin|200|gateways|
| `GET /api/v1/admin/payment-gateways/metrics` |—|admin|200|gateways, transactionAggregates, generatedAt|
| `GET /api/v1/admin/payments` |query (page?, limit?, search?, status?, gateway?, startDate?, endDate?, sortBy?, sortOrder?)|admin|200|application/json|
| `GET /api/v1/admin/payments/:id` |params (id)|admin|200|nextCheckAt, id, bookingId, userId, amount, currency, status, gateway, paymentMethod, gatewayOrderId, gatewayPaymentId, merchantTxnId, webhookVerified, idempotencyKey, attempts, createdAt, updatedAt, booking|
| `GET /api/v1/admin/payments/stats` |—|admin|200|statusDistribution, totalSuccessful, todaySuccessful|
| `GET /api/v1/admin/providers` |—|admin|200|application/json|
| `GET /api/v1/admin/providers/:name/balance` |params (name)|admin|200|provider, currency, availableBalance, lastUpdated|
| `GET /api/v1/admin/providers/:name/health` |params (name)|admin|200|provider, status, latencyMs, message, checkedAt|
| `GET /api/v1/admin/providers/transactions` |query (page?, limit?, providerName?, operation?, bookingId?, responseStatus?, startDate?, endDate?, sortBy?, sortOrder?)|admin|200|application/json|
| `GET /api/v1/admin/providers/transactions/:id` |params (id)|admin|200|id, bookingId, providerName, operation, requestPayload, responsePayload, responseStatus, durationMs, errorMessage, requestId, createdAt|
| `GET /api/v1/admin/refunds` |query (page?, limit?, status?, destination?, startDate?, endDate?, sortBy?, sortOrder?)|admin|200|application/json|
| `GET /api/v1/admin/refunds/:id` |params (id)|admin|200|id, bookingId, paymentId, cancellationId, userId, amount, status, destination, reason, gatewayRefundId, providerRefundRef, retryCount, idempotencyKey, completedAt, createdAt, updatedAt, booking, payment, cancellation, user|
| `GET /api/v1/admin/refunds/stats` |—|admin|200|totalRefunds, totalRefundedAmount, byStatus|
| `GET /api/v1/admin/reports/bookings` |query (startDate?, endDate?, operatorName?, status?, format?)|admin|200|application/json|
| `GET /api/v1/admin/reports/cancellations` |query (startDate?, endDate?, operatorName?, status?, format?)|admin|200|application/json|
| `GET /api/v1/admin/reports/payments` |query (startDate?, endDate?, operatorName?, status?, format?)|admin|200|application/json|
| `GET /api/v1/admin/reports/revenue` |query (startDate?, endDate?, operatorName?, status?, format?)|admin|200|application/json|
| `GET /api/v1/admin/reports/users` |query (startDate?, endDate?, operatorName?, status?, format?)|admin|200|application/json|
| `GET /api/v1/admin/support/tickets` |query (page?, limit?, search?, status?, priority?, category?, assignedTo?, userId?, sortBy?, sortOrder?)|admin|200|application/json|
| `GET /api/v1/admin/support/tickets/:id` |params (id)|admin|404|SUPPORT_TICKET_WITH_ID_':id'_NOT_FOUND_NOT_FOUND|
| `GET /api/v1/admin/system/config` |query (group?)|admin|200|application/json|
| `GET /api/v1/admin/system/config/:key` |params (key)|admin|404|SYSTEM_CONFIGURATION_WITH_KEY_':id'_NOT_FOUND_NOT_FOUND|
| `GET /api/v1/admin/system/feature-flags` |—|admin|200|application/json|
| `GET /api/v1/admin/system/health` |—|admin|200|status, timestamp, uptimeSeconds, database, redis, process|
| `GET /api/v1/admin/users` |query (page?, limit?, search?, role?, status?, sortBy?, sortOrder?, startDate?, endDate?)|admin|200|application/json|
| `GET /api/v1/admin/users/:id` |params (id)|admin|200|id, firstName, lastName, email, phone, role, status, createdAt, updatedAt, _count, activity|
| `GET /api/v1/admin/users/:id/bookings` |params (id)|admin|200|application/json|
| `GET /api/v1/admin/users/:id/payments` |params (id)|admin|200|application/json|
| `GET /api/v1/admin/users/:id/wallet` |params (id)|admin|200|application/json|
| `GET /api/v1/agents/bank-accounts` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/agents/kyc/status` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/agents/profile` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/agents/reports/bookings` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/agents/reports/commissions` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/agents/reports/export` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/agents/staff` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/agents/wallet` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/agents/wallet/statement` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/bookings/:id` |—|anonymous|404|BOOKING_NOT_FOUND_NOT_FOUND|
| `GET /api/v1/bookings/:id/events` |—|anonymous|404|BOOKING_NOT_FOUND_NOT_FOUND|
| `GET /api/v1/bookings/:id/status` |—|anonymous|404|BOOKING_NOT_FOUND_NOT_FOUND|
| `GET /api/v1/bookings/my-bookings` |query (limit?, cursor?, filter?)|anonymous|401|AUTH_INVALID|
| `GET /api/v1/bookings/status/:holdId` |—|anonymous|404|SEAT_HOLD_NOT_FOUND_NOT_FOUND|
| `GET /api/v1/cancellations/:bookingId/check` |params (bookingId)|anonymous|404|BOOKING_NOT_FOUND|
| `GET /api/v1/cancellations/agent-balance` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/cancellations/iscancellable` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/cities` |—|anonymous|200|application/json|
| `GET /api/v1/coupons` |query (category?, type?, page?, limit?)|anonymous|200|application/json|
| `GET /api/v1/coupons/:code` |params (code)|anonymous|404|COUPON_NOT_FOUND|
| `GET /api/v1/holds/:id` |—|anonymous|404|SEAT_HOLD_NOT_FOUND_NOT_FOUND|
| `GET /api/v1/holds/:id/status` |—|anonymous|404|SEAT_HOLD_NOT_FOUND_NOT_FOUND|
| `GET /api/v1/payments/checkout/:merchantTxnId` |—|anonymous|404|CHECKOUT_IS_UNAVAILABLE_NOT_FOUND|
| `GET /api/v1/payments/redirect` |—|anonymous|302|text/plain|
| `GET /api/v1/search` |query (fromCityId, toCityId, journeyDate, isAC?, isSleeper?, operator?, sortBy?, minFare?, maxFare?)|anonymous|400|VALIDATION_ERROR|
| `GET /api/v1/search/bus` |query (fromCityId, toCityId, journeyDate, busId)|anonymous|400|VALIDATION_ERROR|
| `GET /api/v1/seats/:busId/chart` |params (busId)|anonymous|400|VALIDATION_ERROR|
| `GET /api/v1/support/tickets` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/support/tickets/:id` |params (id)|anonymous|401|AUTH_INVALID|
| `GET /api/v1/tickets/:id/pdf` |—|anonymous|404|BOOKING_NOT_FOUND|
| `GET /api/v1/tickets/booking/:bookingId` |—|anonymous|404|BOOKING_NOT_FOUND|
| `GET /api/v1/tickets/booking/:bookingId/pdf` |—|anonymous|404|BOOKING_NOT_FOUND|
| `GET /api/v1/tickets/gds-details` |—|anonymous|400|VALIDATION_ERROR|
| `GET /api/v1/tickets/number/:ticketNumber` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/users/passengers` |query ()|anonymous|401|AUTH_INVALID|
| `GET /api/v1/users/profile` |—|anonymous|401|AUTH_INVALID|
| `GET /api/v1/users/wallet` |—|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/admin/agents/:agentId/credit-limit` |params (agentId)<br>body (creditLimit)|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/admin/bookings/:id/status` |params (id)<br>body (status, reason)|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/admin/cities/:id` |params (id)<br>body (name?, state?, providerCityId?, providerName?, aliases?, active?)|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/admin/commissions/rules/:ruleId` |params (ruleId)<br>body (name?, ruleType?, agentId?, operatorName?, fromCityId?, toCityId?, percentage?, flatAmount?, minFare?, maxCommission?, priority?, effectiveFrom?, effectiveUntil?)|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/admin/coupons/:id` |params (id)<br>body (code?, type?, value?, maxDiscount?, minOrderValue?, status?, description?, termsAndConditions?, usageLimit?, usageLimitPerUser?, applicableRoutes?, applicableOperators?, validFrom?, validUntil?)|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/admin/operators/:id` |params (id)<br>body (name?, code?, contactEmail?, contactPhone?, status?, providerName?, providerOperatorId?, commissionPct?, gstNumber?, panNumber?, address?, city?, state?, metadata?)|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/admin/payment-gateways/:gateway` |—|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/admin/support/tickets/:id` |params (id)<br>body (status?, priority?, category?, assignedTo?)|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/admin/system/config/:key` |params (key)<br>body (value, description?, group?, isSecret?)|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/admin/system/feature-flags/:key` |params (key)<br>body (enabled, metadata?)|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/admin/users/:id` |params (id)<br>body (firstName?, lastName?, phone?, role?, status?)|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/agents/staff/:staffId/role` |—|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/users/passengers/:id` |params (id)<br>body (name, dateOfBirth?, age?, gender, mobile?)|anonymous|401|AUTH_INVALID|
| `PATCH /api/v1/users/profile` |body (firstName?, lastName?, dateOfBirth?, gender?, state?, personalPhone?, contactEmail?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/agents/:agentId/kyc-review` |params (agentId)<br>body (action, rejectionReason?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/agents/:agentId/reactivate` |params (agentId)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/agents/:agentId/suspend` |params (agentId)<br>body (reason)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/bookings/:id/cancel` |params (id)<br>body (reason, initiateRefund?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/bookings/:id/reconcile` |params (id)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/cities` |body (name, state?, providerCityId?, providerName?, aliases?, active?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/cities/sync` |—|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/commissions/rules` |body (name, ruleType, agentId?, operatorName?, fromCityId?, toCityId?, percentage?, flatAmount?, minFare?, maxCommission?, priority?, effectiveFrom?, effectiveUntil?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/commissions/rules/:ruleId/toggle` |params (ruleId)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/coupons` |body (code, type, value, maxDiscount?, minOrderValue?, status?, description?, termsAndConditions?, usageLimit?, usageLimitPerUser?, applicableRoutes?, applicableOperators?, validFrom, validUntil)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/ledger/adjustments` |body (agentId, amount, direction, reason, idempotencyKey?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/notifications/:id/retry` |params (id)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/notifications/broadcast` |body (channel, type?, title, message, targetRole?, targetUserIds?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/operators` |body (name, code, contactEmail, contactPhone, status?, providerName?, providerOperatorId?, commissionPct?, gstNumber?, panNumber?, address?, city?, state?, metadata?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/operators/:id/activate` |params (id)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/operators/:id/suspend` |params (id)<br>body (reason)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/payment-gateways/:gateway/toggle` |—|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/payments/:id/reconcile` |params (id)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/refunds/:id/process` |params (id)<br>body (notes?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/refunds/:id/retry` |params (id)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/support/tickets` |body (userId?, bookingId?, subject, description, category, priority?, assignedTo?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/support/tickets/:id/reply` |params (id)<br>body (message, isInternal?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/system/config` |body (key, value, type?, description?, group?, isSecret?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/system/feature-flags` |body (key, enabled?, description?, metadata?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/users/:id/activate` |params (id)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/admin/users/:id/suspend` |params (id)<br>body (reason)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/agents/bank-accounts` |—|anonymous|401|AUTH_INVALID|
| `POST /api/v1/agents/kyc/documents` |—|anonymous|401|AUTH_INVALID|
| `POST /api/v1/agents/register` |—|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/agents/staff/invite` |—|anonymous|401|AUTH_INVALID|
| `POST /api/v1/agents/wallet/topup` |—|anonymous|401|AUTH_INVALID|
| `POST /api/v1/agents/wallet/topup/:merchantTxnId/confirm` |—|anonymous|401|AUTH_INVALID|
| `POST /api/v1/agents/wallet/topup/confirm` |—|anonymous|401|AUTH_INVALID|
| `POST /api/v1/auth/login` |body (email, password)|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/auth/logout` |—|anonymous|200|application/json|
| `POST /api/v1/auth/otp/send` |body (phone, appHash?)|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/auth/otp/verify` |body (phone, otp, firstName?, lastName?)|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/auth/refresh` |—|anonymous|401|AUTH_INVALID|
| `POST /api/v1/auth/register` |body (email, password, firstName, lastName, phone?)|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/bookings` |body (holdId?, fromCityId, toCityId, fromCityName, toCityName, journeyDate, busId, tripId, pickupCode, pickupLocation, pickupTime, dropoffCode, dropoffLocation, dropoffTime, operatorName, busType, totalFare, baseFare, serviceTax?, contactName, contactEmail, contactPhone, passengers, cancellationPolicy?, pickupSnapshot?, dropoffSnapshot?, expectedPayable?, couponCode?, useWallet?)|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/bookings/checkout-session` |body (holdId?, fromCityId, toCityId, fromCityName, toCityName, journeyDate, busId, tripId, pickupCode, pickupLocation, pickupTime, dropoffCode, dropoffLocation, dropoffTime, operatorName, busType, totalFare, baseFare, serviceTax?, contactName, contactEmail, contactPhone, passengers, cancellationPolicy?, pickupSnapshot?, dropoffSnapshot?, expectedPayable?, couponCode?, useWallet?, gateway?, paymentMode?, redirectUrl?)|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/bookings/lookup` |body (identifier, contact)|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/bookings/status` |—|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/cancellations/:bookingId` |params (bookingId)<br>body (reason?, refundToWallet?)|anonymous|404|BOOKING_NOT_FOUND|
| `POST /api/v1/cancellations/bulk` |body (items, reason?, refundToWallet?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/cancellations/bulk/check` |body (items, reason?, refundToWallet?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/cancellations/cancelseats` |—|anonymous|401|AUTH_INVALID|
| `POST /api/v1/cities/sync` |—|anonymous|401|AUTH_INVALID|
| `POST /api/v1/coupons/validate` |body (code, totalFare, operatorName?, fromCityId?, toCityId?, busId?)|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/holds` |body (fromCityId, toCityId, journeyDate, busId, pickupId, dropoffId, contactInfo, gstDetails?, passengers)|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/holds/status` |—|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/payments/intent` |body (bookingId, gateway?, redirectUrl?, paymentMode?)|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/payments/redirect` |—|anonymous|302|text/plain|
| `POST /api/v1/payments/resume` |body (bookingId, merchantTxnId, gatewayOrderId)|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/payments/verify` |body (bookingId, merchantTxnId, gatewayOrderId?, gatewayPaymentId?)|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/payments/wallet-pay` |body (bookingId)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/payments/webhook/cashfree` |—|anonymous|403|AUTH_FORBIDDEN|
| `POST /api/v1/support/tickets` |body (subject, description, category?, bookingNumber?, contactEmail?, contactPhone?)|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/support/tickets/:id/reply` |params (id)<br>body (message)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/tickets/booking/:bookingId/resend` |body (email?)|anonymous|404|BOOKING_NOT_FOUND|
| `POST /api/v1/tickets/gds-details` |—|anonymous|400|VALIDATION_ERROR|
| `POST /api/v1/users/passengers` |body (name, dateOfBirth?, age?, gender, mobile?)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/users/wallet/topup/intent` |body (amount)|anonymous|401|AUTH_INVALID|
| `POST /api/v1/users/wallet/topup/verify` |body (merchantTxnId, gatewayOrderId, gatewayPaymentId?)|anonymous|401|AUTH_INVALID|
| `PUT /api/v1/agents/profile` |—|anonymous|401|AUTH_INVALID|
