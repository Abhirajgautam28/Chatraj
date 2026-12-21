import projectModel from '../models/project.model.js';
import userModel from '../models/user.model.js';
import mongoose from 'mongoose';
import Message from '../models/message.model.js';
import { validateFileTree, encodeFileTree, decodeFileTree } from '../utils/fileTree.js';

export const createProject = async ({ name, userId, category, users = [] }) => {
  if (!name || !category) {
    throw new Error('Name and category are required');
  }
  if (!userId) {
    throw new Error('UserId is required');
  }

  const memberIds = [...new Set([...(Array.isArray(users) ? users : []), userId].map(String))];
  if (memberIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
    throw new Error('Invalid user id');
  }

  let existing = null;
  const existingQuery = projectModel.findOne({ name: String(name).trim().toLowerCase() });
  existing = existingQuery && typeof existingQuery.select === 'function'
    ? await existingQuery.select('_id')
    : await existingQuery;
  if (existing) throw new Error('Project name already exists');

  try {
    const project = await projectModel.create({
      name,
      category,
      users: memberIds,
    });
    return project;
  } catch (error) {
    if (error && (error.code === 11000 || error.code === '11000' || error?.keyPattern?.name || /duplicate key/i.test(error.message || ''))) {
      throw new Error('Project name already exists');
    }
    throw error;
  }
};

export const getUserProjects = async (userEmail) => {
  const user = await userModel.findOne({ email: userEmail });
  if (!user) throw new Error('User not found');

  return await projectModel.find({ users: { $in: [user._id] } }, '-fileTree');
};

export const getProjectById = async ({ projectId, userId }) => {
    if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
        throw new Error("Invalid projectId")
    }

    const project = await projectModel.findOne({
        _id: projectId
    }).populate('users', '_id firstName lastName');

    if (!project) {
        throw new Error("Project not found");
    }

    if (userId) {
        const isMember = project.users.some(u => u._id && u._id.toString() === userId.toString());
        if (!isMember) {
            throw new Error("Unauthorized access");
        }
    }

    if (project && (!project.fileTree || typeof project.fileTree !== 'object')) {
        project.fileTree = {};
    }

    return project;
};

export const addUsersToProject = async ({ projectId, users, userId }) => {
    if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
        throw new Error("Invalid projectId");
    }
    if (!users || !Array.isArray(users)) {
        throw new Error("users are required");
    }
    if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
        throw new Error("Invalid userId");
    }
    if (users.length === 0 || users.length > 50 || users.some((u) => typeof u !== 'string' || !mongoose.Types.ObjectId.isValid(u))) {
        throw new Error("users must be a list of valid user ids");
    }

    const project = await projectModel.findOne({ _id: projectId, users: userId });
    if (!project) {
        throw new Error("Unauthorized access");
    }

    const existing = await userModel.countDocuments({ _id: { $in: users } });
    if (existing !== new Set(users).size) {
        throw new Error("One or more users do not exist");
    }

    return await projectModel.findOneAndUpdate(
        { _id: projectId },
        { $addToSet: { users: { $each: users } } },
        { returnDocument: 'after' }
    );
};

export const updateFileTree = async ({ projectId, fileTree, userId }) => {
    if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
        throw new Error("Invalid projectId");
    }

    validateFileTree(fileTree);
    // Escape '.' in file names so they survive MongoDB; decoded again by the model's toJSON.
    const safeFileTree = encodeFileTree(JSON.parse(JSON.stringify(fileTree)));

    if (userId) {
        const project = await projectModel.findOne({ _id: projectId, users: userId });
        if (!project) throw new Error("Unauthorized access");
    }

    return await projectModel.findOneAndUpdate(
        { _id: projectId },
        { $set: { fileTree: safeFileTree } },
        { returnDocument: 'after' }
    );
};

export const getCountsByCategory = async (userEmail) => {
    const allCategories = [
        'DSA', 'Frontend Development', 'Backend Development', 'Fullstack Development',
        'Code Review & Optimization', 'Testing & QA', 'API Development', 'Database Engineering',
        'Software Architecture', 'Version Control & Git', 'Agile Project Management',
        'CI/CD Automation', 'Debugging & Troubleshooting', 'Documentation Generation', 'Code Refactoring'
    ];

    const user = await userModel.findOne({ email: userEmail });
    if (!user) throw new Error('User not found');

    const counts = await projectModel.aggregate([
        { $match: { users: { $in: [user._id] } } },
        { $group: { _id: "$category", count: { $sum: 1 } } }
    ]);

    const result = {};
    allCategories.forEach(cat => { result[cat] = 0; });
    counts.forEach(item => {
        if (result.hasOwnProperty(item._id)) result[item._id] = item.count;
    });
    return result;
};

/** Public showcase: only non-sensitive fields (no ids, members or file contents). */
export const getShowcase = async () => {
    const counts = await projectModel.aggregate([
        { $unwind: '$users' },
        { $group: { _id: '$_id', memberCount: { $sum: 1 } } },
        { $sort: { memberCount: -1 } },
        { $limit: 10 },
    ]);
    if (!counts.length) return [];
    const projects = await projectModel.find({ _id: { $in: counts.map((c) => c._id) } }, 'name category');
    const byId = new Map(projects.map((p) => [String(p._id), p]));
    return counts
        .map((c) => {
            const p = byId.get(String(c._id));
            return p ? { name: p.name, category: p.category, memberCount: c.memberCount } : null;
        })
        .filter(Boolean);
};


export const getSettings = async (projectId, userId) => {
    const project = await projectModel.findById(projectId);
    if (!project) throw new Error('Project not found');

    const isMember = project.users && project.users.some(u => u.toString() === userId.toString());
    if (!isMember) throw new Error('Unauthorized access');

    return project.settings || {};
};

export const updateSettings = async (projectId, userId, settings) => {
    if (!settings || typeof settings !== 'object' || Array.isArray(settings) || JSON.stringify(settings).length > 20000) {
        throw new Error('Invalid settings');
    }
    const project = await projectModel.findById(projectId);
    if (!project) throw new Error('Project not found');

    const isMember = project.users && project.users.some(u => u.toString() === userId.toString());
    if (!isMember) throw new Error('Unauthorized access');

    project.settings = settings;
    await project.save();
    return project.settings;
};

export const updateSidebarSettings = async (projectId, userId, sidebar) => {
    if (!sidebar || typeof sidebar !== 'object') throw new Error('Sidebar settings required');

    const project = await projectModel.findById(projectId);
    if (!project) throw new Error('Project not found');

    const isMember = project.users && project.users.some(u => u.toString() === userId.toString());
    if (!isMember) throw new Error('Unauthorized access');

    project.settings = project.settings || {};
    project.settings.sidebar = { ...project.settings.sidebar, ...sidebar };
    await project.save();
    return project.settings.sidebar;
};

/** Merge `patch` (already normalised) into the stored tree; returns the merged, decoded tree. */
export const getMessageHistory = async ({ projectId, userId, limit = 100, before }) => {
    if (!mongoose.Types.ObjectId.isValid(projectId)) throw new Error('Invalid projectId');
    const project = await projectModel.findOne({ _id: projectId, users: userId }).select('_id');
    if (!project) throw new Error('Unauthorized access');

    const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 100, 1), 100);
    const query = { conversationId: projectId };
    if (before) {
        if (!mongoose.Types.ObjectId.isValid(before)) throw new Error('Invalid before cursor');
        query._id = { $lt: before };
    }

    const messages = await Message.find(query).sort({ createdAt: -1, _id: -1 }).limit(safeLimit);
    const nextCursor = messages.length === safeLimit ? String(messages[messages.length - 1]._id) : null;
    return { messages: messages.reverse(), nextCursor };
};

export const mergeFileTree = async ({ projectId, patch, userId }) => {
    if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
        throw new Error("Invalid projectId");
    }
    const project = await projectModel.findOne({ _id: projectId, users: userId }).select('fileTree');
    if (!project) throw new Error("Unauthorized access");

    const current = project.fileTree && typeof project.fileTree === 'object' ? decodeFileTree(project.fileTree) : {};
    const merged = { ...current, ...patch };
    validateFileTree(merged);
    await projectModel.findOneAndUpdate(
        { _id: projectId },
        { $set: { fileTree: encodeFileTree(JSON.parse(JSON.stringify(merged))) } },
        { returnDocument: 'after' }
    );
    return merged;
};
