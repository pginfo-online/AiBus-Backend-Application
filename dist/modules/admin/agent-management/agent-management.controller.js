"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentManagementController = void 0;
const agent_management_service_1 = require("./agent-management.service");
const response_1 = require("../../../shared/utils/response");
class AgentManagementController {
    static instance;
    agentService;
    constructor() {
        this.agentService = agent_management_service_1.AgentManagementService.getInstance();
    }
    static getInstance() {
        if (!AgentManagementController.instance) {
            AgentManagementController.instance = new AgentManagementController();
        }
        return AgentManagementController.instance;
    }
    getAgentStats = async (_req, res, next) => {
        try {
            const stats = await this.agentService.getAgentStats();
            response_1.ApiResponse.success(res, stats);
        }
        catch (error) {
            next(error);
        }
    };
    listAgents = async (req, res, next) => {
        try {
            const query = req.validatedQuery || req.query;
            const result = await this.agentService.listAgents(query);
            response_1.ApiResponse.success(res, result);
        }
        catch (error) {
            next(error);
        }
    };
    onboardAgent = async (req, res, next) => {
        try {
            const adminId = req.user?.sub || 'SYSTEM';
            const body = req.body;
            const result = await this.agentService.onboardAgent(adminId, body);
            response_1.ApiResponse.created(res, result, 'Partner agent onboarded successfully');
        }
        catch (error) {
            next(error);
        }
    };
    getAgentDetails = async (req, res, next) => {
        try {
            const agentId = String(req.params.agentId);
            const agent = await this.agentService.getAgentDetails(agentId);
            response_1.ApiResponse.success(res, agent);
        }
        catch (error) {
            next(error);
        }
    };
    getAgentBookings = async (req, res, next) => {
        try {
            const agentId = String(req.params.agentId);
            const query = req.validatedQuery || req.query;
            const result = await this.agentService.getAgentBookings(agentId, query);
            response_1.ApiResponse.success(res, result);
        }
        catch (error) {
            next(error);
        }
    };
    listWalletTopups = async (req, res, next) => {
        try {
            const query = req.validatedQuery || req.query;
            const result = await this.agentService.listWalletTopups(query);
            response_1.ApiResponse.success(res, result);
        }
        catch (error) {
            next(error);
        }
    };
    reviewKyc = async (req, res, next) => {
        try {
            const agentId = String(req.params.agentId);
            const adminId = req.user?.sub || 'SYSTEM';
            const body = req.body;
            const result = await this.agentService.reviewKyc(agentId, adminId, body);
            response_1.ApiResponse.success(res, result, `KYC review updated: ${body.action}`);
        }
        catch (error) {
            next(error);
        }
    };
    reviewKycDocument = async (req, res, next) => {
        try {
            const agentId = String(req.params.agentId);
            const docId = String(req.params.docId);
            const adminId = req.user?.sub || 'SYSTEM';
            const body = req.body;
            const result = await this.agentService.reviewKycDocument(agentId, docId, adminId, body);
            response_1.ApiResponse.success(res, result, `KYC document review updated: ${body.action}`);
        }
        catch (error) {
            next(error);
        }
    };
    suspendAgent = async (req, res, next) => {
        try {
            const agentId = String(req.params.agentId);
            const adminId = req.user?.sub || 'SYSTEM';
            const body = req.body;
            const result = await this.agentService.suspendAgent(agentId, adminId, body);
            response_1.ApiResponse.success(res, result, 'Agent suspended and wallet frozen');
        }
        catch (error) {
            next(error);
        }
    };
    reactivateAgent = async (req, res, next) => {
        try {
            const agentId = String(req.params.agentId);
            const result = await this.agentService.reactivateAgent(agentId);
            response_1.ApiResponse.success(res, result, 'Agent reactivated and wallet unfrozen');
        }
        catch (error) {
            next(error);
        }
    };
    updateCreditLimit = async (req, res, next) => {
        try {
            const agentId = String(req.params.agentId);
            const body = req.body;
            const result = await this.agentService.updateCreditLimit(agentId, body);
            response_1.ApiResponse.success(res, result, 'Agent credit limit updated');
        }
        catch (error) {
            next(error);
        }
    };
}
exports.AgentManagementController = AgentManagementController;
//# sourceMappingURL=agent-management.controller.js.map