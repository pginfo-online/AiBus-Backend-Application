"use strict";
// ---------------------------------------------------------------------------
// Admin Refund Management — Controller
// ---------------------------------------------------------------------------
Object.defineProperty(exports, "__esModule", { value: true });
exports.RefundManagementController = void 0;
const refund_management_service_1 = require("./refund-management.service");
const utils_1 = require("../../../shared/utils");
class RefundManagementController {
    service = refund_management_service_1.RefundManagementService.getInstance();
    listRefunds = async (req, res, next) => {
        try {
            const result = await this.service.listRefunds(req.query);
            utils_1.ApiResponse.paginated(res, result.items, result.pagination, 'Refunds retrieved successfully');
        }
        catch (error) {
            next(error);
        }
    };
    getRefundById = async (req, res, next) => {
        try {
            const id = req.params.id;
            const refund = await this.service.getRefundById(id);
            utils_1.ApiResponse.success(res, refund, 'Refund details retrieved successfully');
        }
        catch (error) {
            next(error);
        }
    };
    lookupBookingForRefund = async (req, res, next) => {
        try {
            const query = String(req.query.query || '');
            const result = await this.service.lookupBookingForRefund(query);
            utils_1.ApiResponse.success(res, result, 'Booking refund eligibility retrieved');
        }
        catch (error) {
            next(error);
        }
    };
    createManualRefund = async (req, res, next) => {
        try {
            const adminId = req.user.sub;
            const result = await this.service.createManualRefund(req.body, adminId);
            utils_1.ApiResponse.created(res, result, 'Manual refund created successfully');
        }
        catch (error) {
            next(error);
        }
    };
    processRefund = async (req, res, next) => {
        try {
            const adminId = req.user.sub;
            const id = req.params.id;
            const result = await this.service.processRefund(id, adminId, req.body);
            utils_1.ApiResponse.success(res, result, req.body?.mode === 'MANUAL_SETTLEMENT'
                ? 'Refund marked as manually settled'
                : 'Refund scheduled for gateway processing');
        }
        catch (error) {
            next(error);
        }
    };
    reverseRefund = async (req, res, next) => {
        try {
            const adminId = req.user.sub;
            const id = req.params.id;
            const result = await this.service.reverseRefund(id, adminId, req.body.reason);
            utils_1.ApiResponse.success(res, result, 'Refund reversed successfully');
        }
        catch (error) {
            next(error);
        }
    };
    retryRefund = async (req, res, next) => {
        try {
            const adminId = req.user.sub;
            const id = req.params.id;
            const result = await this.service.retryRefund(id, adminId);
            utils_1.ApiResponse.success(res, result, 'Refund retry scheduled successfully');
        }
        catch (error) {
            next(error);
        }
    };
    getRefundStats = async (req, res, next) => {
        try {
            const stats = await this.service.getRefundStats(req.query);
            utils_1.ApiResponse.success(res, stats, 'Refund statistics retrieved successfully');
        }
        catch (error) {
            next(error);
        }
    };
}
exports.RefundManagementController = RefundManagementController;
//# sourceMappingURL=refund-management.controller.js.map