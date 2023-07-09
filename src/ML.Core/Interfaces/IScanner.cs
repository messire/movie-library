using ML.Core.Models;

namespace ML.Core.Interfaces;

/// <summary>
/// File directory scanner
/// </summary>
public interface IScanner
{
    /// <summary>
    /// Find videos in path
    /// </summary>
    /// <param name="path">Directory path</param>
    /// <returns></returns>
    IEnumerable<VideoFile> FindVideos(string path);
}