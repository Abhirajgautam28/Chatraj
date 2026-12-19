import * as projectService from '../../../services/project.service.js';
import projectModel from '../../../models/project.model.js';
import userModel from '../../../models/user.model.js';
import mongoose from 'mongoose';

jest.mock('../../../models/project.model.js');
jest.mock('../../../models/user.model.js');

const id = () => new mongoose.Types.ObjectId().toString();

describe('project.service file tree persistence', () => {
    afterEach(() => jest.clearAllMocks());

    test('updateFileTree stores dot-escaped keys (so app.js survives MongoDB)', async () => {
        const projectId = id(); const userId = id();
        projectModel.findOne.mockResolvedValue({ _id: projectId });
        projectModel.findOneAndUpdate.mockResolvedValue({ _id: projectId });
        await projectService.updateFileTree({ projectId, userId, fileTree: { 'app.js': { file: { contents: 'x.y' } } } });
        const stored = projectModel.findOneAndUpdate.mock.calls[0][1].$set.fileTree;
        expect(Object.keys(stored)).toEqual(['app\uFF0Ejs']);
        expect(stored['app\uFF0Ejs'].file.contents).toBe('x.y');
    });

    test('updateFileTree rejects operator keys and non-members', async () => {
        const projectId = id(); const userId = id();
        projectModel.findOne.mockResolvedValue({ _id: projectId });
        await expect(projectService.updateFileTree({ projectId, userId, fileTree: { $set: {} } })).rejects.toThrow('Invalid fileTree');
        projectModel.findOne.mockResolvedValue(null);
        await expect(projectService.updateFileTree({ projectId, userId, fileTree: { a: {} } })).rejects.toThrow('Unauthorized access');
    });

    test('mergeFileTree keeps existing files and lets the patch override', async () => {
        const projectId = id(); const userId = id();
        projectModel.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue({ fileTree: { 'old\uFF0Ejs': { file: { contents: 'old' } }, 'keep\uFF0Etxt': { file: { contents: 'k' } } } }) });
        projectModel.findOneAndUpdate.mockResolvedValue({});
        const merged = await projectService.mergeFileTree({ projectId, userId, patch: { 'old.js': { file: { contents: 'new' } } } });
        expect(merged['old.js'].file.contents).toBe('new');
        expect(merged['keep.txt'].file.contents).toBe('k');
    });

    test('addUsersToProject validates ids and existence', async () => {
        const projectId = id(); const userId = id();
        await expect(projectService.addUsersToProject({ projectId, users: ['bad'], userId })).rejects.toThrow('users must be a list of valid user ids');
        projectModel.findOne.mockResolvedValue({ _id: projectId });
        userModel.countDocuments.mockResolvedValue(0);
        await expect(projectService.addUsersToProject({ projectId, users: [id()], userId })).rejects.toThrow('One or more users do not exist');
    });

    test('getShowcase exposes only name, category and memberCount', async () => {
        const pid = new mongoose.Types.ObjectId();
        projectModel.aggregate.mockResolvedValue([{ _id: pid, memberCount: 3 }]);
        projectModel.find.mockResolvedValue([{ _id: pid, name: 'p', category: 'DSA', users: ['secret'], fileTree: { a: 1 } }]);
        expect(await projectService.getShowcase()).toEqual([{ name: 'p', category: 'DSA', memberCount: 3 }]);
    });
});
